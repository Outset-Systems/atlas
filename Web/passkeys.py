import hashlib
import hmac
import ipaddress
import json
import logging
import secrets
import time
from urllib.parse import urlparse

import envnames
import settings

log = logging.getLogger("atlas.auth.passkeys")

CHALLENGE_TTL_S = 5 * 60
MAX_PASSKEYS = 10
NAME_MAX = 64

SIGN_IN = "_pk_auth"
REGISTER = "_pk_reg"
CONFIRM = "_pk_confirm"
STEP_UP = "_pk_stepup"
STEP_UP_S = 5 * 60

_warned = set()


class Refused(Exception):
    pass



def _switched_off():
    raw = (envnames.env("ATLAS_PASSKEYS") or "").strip()
    if not raw:
        return False
    said = envnames.yes_no(raw)
    if said is None:
        if raw not in _warned:
            _warned.add(raw)
            log.warning("ATLAS_PASSKEYS=%r is neither a yes nor a no word: passkeys are off",
                        raw[:40])
        return True
    return not said


def _site():
    raw = (settings.PUBLIC_URL or "").strip()
    if not raw:
        return None
    try:
        site = urlparse(raw)
        site.port
    except ValueError:
        return None
    return site


def _is_ip(host):
    try:
        ipaddress.ip_address(host.strip("[]"))
    except ValueError:
        return False
    return True


def rp_id():
    if _switched_off():
        return ""
    site = _site()
    host = (site.hostname or "") if site else ""
    if not host or _is_ip(host):
        return ""
    local = host == "localhost" or host.endswith(".localhost")
    if site.scheme == "https" or (site.scheme == "http" and local):
        return host
    return ""


def origin():
    site = _site()
    if not site or not site.hostname:
        return ""
    port = site.port
    default = {"https": 443, "http": 80}.get(site.scheme)
    return f"{site.scheme}://{site.hostname}" + (f":{port}" if port and port != default else "")


def enabled():
    if not rp_id():
        return False
    import ldap_backend
    try:
        return "local" in ldap_backend.backends()
    except ValueError:
        return False


def for_account(acc):
    return bool(acc and acc.get("source") == "local" and enabled())


def accounts_count(acc):
    import accounts
    return accounts.count_passkeys(acc["id"]) if for_account(acc) else 0


def counts_as_second_factor(acc):
    import accounts
    return for_account(acc) and accounts.count_passkeys(acc["id"]) > 0


def legacy_user_handle(user_id, secret):
    key = secret
    if isinstance(key, str):
        key = key.encode()
    return hmac.new(key, f"atlas-passkey:{user_id}".encode(), hashlib.sha256).digest()


def user_handle(user_id, secret):
    """The handle stored with the account. Passkeys made before handles were
    stored used an HMAC of the session secret; that value is pinned the first
    time it is needed, so rotating the secret later does not strand them."""
    import accounts
    fallback = (legacy_user_handle(user_id, secret) if accounts.count_passkeys(user_id)
                else secrets.token_bytes(32))
    return accounts.webauthn_handle(user_id, fallback)


def pin_legacy_handles(secret):
    import accounts
    pinned = 0
    for user_id in accounts.users_with_unpinned_passkeys():
        accounts.webauthn_handle(user_id, legacy_user_handle(user_id, secret))
        pinned += 1
    if pinned:
        log.info("passkeys: pinned the user handle of %d account(s)", pinned)
    return pinned



def _stash(store, key, challenge, **more):
    from webauthn.helpers import bytes_to_base64url
    store[key] = {"c": bytes_to_base64url(challenge), "at": time.time(), **more}


def take(store, key):
    import accounts
    entry = store.pop(key, None)
    if not isinstance(entry, dict):
        return None
    if time.time() - float(entry.get("at") or 0) > CHALLENGE_TTL_S:
        return None
    first = accounts.use_challenge(str(entry.get("c") or ""), CHALLENGE_TTL_S)
    return entry if first else None


def _options(opts):
    from webauthn import options_to_json
    return json.loads(options_to_json(opts))



def sign_in_options(store):
    from webauthn import generate_authentication_options
    from webauthn.helpers.structs import UserVerificationRequirement
    opts = generate_authentication_options(
        rp_id=rp_id(), user_verification=UserVerificationRequirement.REQUIRED)
    _stash(store, SIGN_IN, opts.challenge)
    return _options(opts)


def verify_sign_in(credential, entry, key, acc, secret):
    from webauthn import verify_authentication_response
    from webauthn.helpers import base64url_to_bytes
    if not entry:
        raise Refused("no pending challenge")
    if not key or not acc:
        raise Refused("unknown passkey")
    try:
        checked = verify_authentication_response(
            credential=credential,
            expected_challenge=base64url_to_bytes(entry["c"]),
            expected_rp_id=rp_id(), expected_origin=origin(),
            credential_public_key=bytes(key["public_key"]),
            credential_current_sign_count=int(key["sign_count"] or 0),
            require_user_verification=True)
    except Exception as exc:
        raise Refused(f"{type(exc).__name__}: {str(exc)[:120]}") from None
    if not checked.user_verified:
        raise Refused("the device did not verify the person")
    handle = ((credential.get("response") or {}).get("userHandle")
              if isinstance(credential, dict) else None)
    if handle:
        try:
            given = base64url_to_bytes(str(handle))
        except Exception:
            raise Refused("unreadable user handle") from None
        if not hmac.compare_digest(given, user_handle(acc["id"], secret)):
            raise Refused("user handle names another account")
    return checked



def confirm_options(acc, store):
    import accounts
    from webauthn import generate_authentication_options
    from webauthn.helpers import base64url_to_bytes
    from webauthn.helpers.structs import (PublicKeyCredentialDescriptor,
                                          UserVerificationRequirement)
    held = accounts.list_passkeys(acc["id"])
    if not held:
        raise Refused("no passkeys")
    opts = generate_authentication_options(
        rp_id=rp_id(), user_verification=UserVerificationRequirement.REQUIRED,
        allow_credentials=[PublicKeyCredentialDescriptor(id=base64url_to_bytes(k["credential_id"]))
                           for k in held])
    _stash(store, CONFIRM, opts.challenge, uid=acc["id"])
    return _options(opts)


def stepped_up(store, acc):
    mark = store.get(STEP_UP)
    return (isinstance(mark, dict) and acc and mark.get("uid") == acc.get("id")
            and time.time() - float(mark.get("at") or 0) <= STEP_UP_S)


def step_up(store, acc):
    store[STEP_UP] = {"uid": acc["id"], "at": time.time()}


def registration_options(acc, store, secret, name=""):
    import accounts
    from webauthn import generate_registration_options
    from webauthn.helpers import base64url_to_bytes
    from webauthn.helpers.structs import (AuthenticatorSelectionCriteria,
                                          PublicKeyCredentialDescriptor,
                                          ResidentKeyRequirement,
                                          UserVerificationRequirement)
    held = accounts.list_passkeys(acc["id"])
    opts = generate_registration_options(
        rp_id=rp_id(), rp_name=settings.APP_BRAND,
        user_id=user_handle(acc["id"], secret), user_name=acc["username"],
        user_display_name=acc.get("display_name") or acc["username"],
        authenticator_selection=AuthenticatorSelectionCriteria(
            resident_key=ResidentKeyRequirement.REQUIRED,
            user_verification=UserVerificationRequirement.REQUIRED),
        exclude_credentials=[PublicKeyCredentialDescriptor(id=base64url_to_bytes(k["credential_id"]))
                             for k in held])
    _stash(store, REGISTER, opts.challenge, uid=acc["id"], name=str(name or "")[:NAME_MAX])
    return _options(opts)


def verify_registration(credential, entry):
    from webauthn import verify_registration_response
    from webauthn.helpers import base64url_to_bytes
    if not entry or not isinstance(credential, dict):
        raise Refused("no pending challenge")
    try:
        checked = verify_registration_response(
            credential=credential,
            expected_challenge=base64url_to_bytes(entry["c"]),
            expected_rp_id=rp_id(), expected_origin=origin(),
            require_user_verification=True)
    except Exception as exc:
        raise Refused(f"{type(exc).__name__}: {str(exc)[:120]}") from None
    if not checked.user_verified:
        raise Refused("the device did not verify the person")
    return checked


def credential_text(raw):
    from webauthn.helpers import bytes_to_base64url
    return bytes_to_base64url(raw)
