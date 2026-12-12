import logging
import time
from functools import wraps

from flask import Blueprint, abort, jsonify, session

import atlas_auth
import security

from . import NAME_LIMIT, _body, _text, bp

log = logging.getLogger("atlas.api.v2")

_GENERIC_FAIL = "Invalid credentials."
_MFA_PENDING_TTL = 300
_ENROLL_TTL = 15 * 60

auth_bp = Blueprint("auth", __name__, url_prefix="/auth")


@auth_bp.before_request
def _modes_only():
    if not atlas_auth.sessions_enabled():
        abort(404)
    return None



def same_origin_required(view):
    @wraps(view)
    def guarded(*args, **kwargs):
        refusal = security.same_origin_refusal()
        if refusal:
            return refusal
        return view(*args, **kwargs)
    return guarded


def session_required(view):
    @wraps(view)
    def guarded(*args, **kwargs):
        if not atlas_auth.current_account():
            return jsonify({"ok": False, "error": "Sign in required."}), 401
        return view(*args, **kwargs)
    return guarded


def admin_required(view):
    @wraps(view)
    def guarded(*args, **kwargs):
        if not atlas_auth.current_account().get("is_admin"):
            return jsonify({"ok": False, "error": "Admin account required."}), 403
        return view(*args, **kwargs)
    return session_required(guarded)


def _too_many():
    return jsonify({"ok": False, "error": "Too many attempts. Try again later."}), 429


def _name(username):
    return username.strip().lower()


def _enroll_pending_user():
    import accounts
    if not session.get("_mfa_enroll"):
        return None
    username = session.get("user")
    acc = accounts.get_user(username) if username else None
    if (acc and acc.get("active")
            and session.get("_epoch") == acc.get("session_epoch", 0)
            and time.time() - session.get("_start", 0) <= _ENROLL_TTL):
        return username
    return None


def _mfa_subject():
    acc = atlas_auth.current_account()
    if acc:
        return acc["username"]
    return _enroll_pending_user()


def _reauth_refusal(acc, data):
    import accounts
    import ldap_backend
    import passkeys
    username = acc["username"]
    ip = atlas_auth.client_ip()
    if acc.get("source") == "local" and passkeys.stepped_up(session, acc):
        return None
    if acc.get("mfa_enabled"):
        code = _text(data, "code").strip()
        if not code:
            return jsonify({"ok": False, "error":
                            "A current authenticator code is required."}), 400
        if not accounts.verify_mfa_code(username, code):
            accounts.record_failure(username, ip)
            return jsonify({"ok": False, "error": "Incorrect code."}), 403
    if acc.get("source") == "oidc":
        return _fresh_sso_refusal()
    current = _text(data, "current")
    if not current:
        return jsonify({"ok": False, "error": "Current password is required."}), 400
    if acc.get("source") == "local":
        ok = bool(accounts.verify_password(username, current))
    else:
        ok, _info = ldap_backend.authenticate(username, current)
    if not ok:
        accounts.record_failure(username, ip)
        return jsonify({"ok": False, "error": "Current password is wrong."}), 401
    return None


SSO_REAUTH_S = 5 * 60


def _fresh_sso_refusal():
    if time.time() - session.get("_start", 0) <= SSO_REAUTH_S:
        return None
    return jsonify({"ok": False, "reauth": True,
                    "reauth_url": "/auth/oidc/start?reauth=1&next=/",
                    "error": "Sign in again with single sign-on to confirm it is you, "
                             "then try this again within five minutes."}), 401


def _try_backends(username, password):
    import accounts
    import ldap_backend
    for backend in ldap_backend.backends():
        if backend == "local":
            acc = accounts.verify_password(username, password)
            if acc:
                return acc, "local"
        elif backend == "ldap":
            ok, info = ldap_backend.authenticate(username, password)
            if ok:
                acc = accounts.upsert_ldap_user(
                    info["username"], display_name=info["display_name"],
                    email=info["email"], groups=info["groups"],
                    is_admin=info["is_admin"])
                return acc, "ldap"
    return None, None



@auth_bp.route("/login", methods=["POST"])
@same_origin_required
def api_login():
    import accounts
    data = _body()
    username = _name(_text(data, "username", NAME_LIMIT))
    password = _text(data, "password")
    ip = atlas_auth.client_ip()
    if accounts.throttled(username, ip):
        accounts.audit("login_locked", username, ip)
        return _too_many()

    try:
        acc, source = _try_backends(username, password)
    except accounts.SourceConflict as exc:
        log.error("v2: auth backend misconfigured: %s", exc)
        accounts.record_failure(username, ip)
        accounts.audit("login_fail", username, ip, "source conflict")
        return jsonify({"ok": False, "error": _GENERIC_FAIL}), 401
    except ValueError as exc:
        log.error("v2: auth backend misconfigured: %s", exc)
        return jsonify({"ok": False, "error": "Sign-in is misconfigured — see the server log."}), 500

    if not acc or not acc.get("active"):
        accounts.record_failure(username, ip)
        accounts.audit("login_fail", username, ip,
                       "inactive" if acc else "bad credentials")
        return jsonify({"ok": False, "error": _GENERIC_FAIL}), 401

    outcome = atlas_auth.finish_primary_login(acc, source, ip)
    if outcome == "mfa":
        return jsonify({"ok": True, "mfa_required": True})
    if outcome == "backup":
        return jsonify({"ok": True, "mfa_required": True, "backup_only": True})
    if outcome == "passkey":
        return jsonify({"ok": False, "passkey_required": True, "error":
                        "This account signs in with its passkey."}), 401
    if outcome == "enroll":
        import passkeys
        body = {"ok": True, "mfa_setup_required": True}
        if passkeys.for_account(acc):
            body["passkey_enroll"] = True
        return jsonify(body)
    return jsonify({"ok": True, "mfa_required": False,
                    "is_admin": bool(acc.get("is_admin"))})


@auth_bp.route("/login/mfa", methods=["POST"])
@same_origin_required
def api_login_mfa():
    import accounts
    username = session.get("_mfa_user")
    ip = atlas_auth.client_ip()
    if accounts.throttled(username or "", ip):
        return _too_many()
    started = session.get("_mfa_started", 0)
    if not username or time.time() - started > _MFA_PENDING_TTL:
        session.pop("_mfa_user", None)
        session.pop("_mfa_started", None)
        return jsonify({"ok": False, "error": "Login expired — sign in again."}), 401
    code = _text(_body(), "code")
    if not accounts.verify_mfa_or_backup(username, code):
        accounts.record_failure(username, ip)
        accounts.audit("login_mfa_fail", username, ip)
        return jsonify({"ok": False, "error": "Incorrect code."}), 401
    acc = accounts.get_user(username)
    if not acc or not acc.get("active"):
        session.clear()
        return jsonify({"ok": False, "error": _GENERIC_FAIL}), 401
    accounts.clear_failures(username)
    atlas_auth.establish_session(acc)
    accounts.touch_login(username)
    accounts.audit("login_ok", username, ip, "mfa")
    return jsonify({"ok": True, "is_admin": bool(acc.get("is_admin"))})


@auth_bp.route("/logout", methods=["POST"])
@same_origin_required
def api_logout():
    import accounts
    user = session.get("user", "")
    session.clear()
    if user:
        accounts.audit("logout", user, atlas_auth.client_ip())
    return jsonify({"ok": True})


@auth_bp.route("/me")
def api_me():
    import accounts
    acc = atlas_auth.current_account()
    if not acc:
        pending = _enroll_pending_user()
        if pending:
            return jsonify({"authenticated": False, "mfa_setup_required": True,
                            "username": pending})
        return jsonify({"authenticated": False})
    return jsonify({"authenticated": True, "username": acc["username"],
                    "display_name": acc.get("display_name") or acc["username"],
                    "email": acc.get("email") or "",
                    "source": acc.get("source"),
                    "is_admin": bool(acc.get("is_admin")),
                    "mfa_enabled": bool(acc.get("mfa_enabled")),
                    "groups": accounts.groups_of(acc)})



@auth_bp.route("/mfa/setup", methods=["POST"])
@same_origin_required
def api_mfa_setup():
    import accounts
    username = _mfa_subject()
    if not username:
        return jsonify({"ok": False, "error": "Sign in first."}), 401
    ip = atlas_auth.client_ip()
    if accounts.throttled(username, ip):
        return _too_many()
    acc = atlas_auth.current_account()
    if acc:
        refusal = _reauth_refusal(acc, _body())
        if refusal:
            return refusal
    try:
        secret, uri, qr_svg = accounts.start_mfa_enrollment(
            username, reauthenticated=bool(acc))
    except ValueError as exc:
        return jsonify({"ok": False, "error": str(exc)}), 403
    return jsonify({"ok": True, "secret": secret, "uri": uri, "qr_svg": qr_svg})


@auth_bp.route("/mfa/confirm", methods=["POST"])
@same_origin_required
def api_mfa_confirm():
    import accounts
    username = _mfa_subject()
    ip = atlas_auth.client_ip()
    if not username:
        return jsonify({"ok": False, "error": "Sign in first."}), 401
    if accounts.throttled(username, ip):
        return _too_many()
    code = _text(_body(), "code")
    try:
        backup_codes = accounts.confirm_mfa(username, code)
    except ValueError as exc:
        accounts.record_failure(username, ip)
        return jsonify({"ok": False, "error": str(exc)}), 400
    was_enrollment = bool(session.pop("_mfa_enroll", None))
    acc = accounts.get_user(username)
    atlas_auth.establish_session(acc)
    if was_enrollment:
        accounts.touch_login(username)
    accounts.audit("mfa_enrolled", username, ip)
    return jsonify({"ok": True, "backup_codes": backup_codes})


@auth_bp.route("/mfa/disable", methods=["POST"])
@same_origin_required
@session_required
def api_mfa_disable():
    import accounts
    import passkeys
    acc = atlas_auth.current_account()
    has_passkey = passkeys.counts_as_second_factor(acc)
    if atlas_auth.mfa_policy_applies(acc) and not has_passkey:
        return jsonify({"ok": False, "error":
                        "This Atlas requires a second factor (ATLAS_MFA_REQUIRED). "
                        "Add a passkey before turning the authenticator app off."}), 403
    ip = atlas_auth.client_ip()
    if accounts.throttled(acc["username"], ip):
        return _too_many()
    refusal = _reauth_refusal(acc, _body())
    if refusal:
        return refusal
    accounts.disable_mfa(acc["username"], keep_backup_codes=has_passkey)
    fresh = accounts.get_user(acc["username"])
    atlas_auth.establish_session(fresh)
    accounts.audit("mfa_disabled", acc["username"], atlas_auth.client_ip())
    return jsonify({"ok": True})


@auth_bp.route("/password", methods=["POST"])
@same_origin_required
@session_required
def api_change_password():
    import accounts
    acc = atlas_auth.current_account()
    if acc.get("source") != "local":
        return jsonify({"ok": False, "error":
                        "Directory accounts change their password in the directory."}), 400
    data = _body()
    ip = atlas_auth.client_ip()
    if accounts.throttled(acc["username"], ip):
        return _too_many()
    if not accounts.verify_password(acc["username"], _text(data, "current")):
        accounts.record_failure(acc["username"], ip)
        return jsonify({"ok": False, "error": "Current password is wrong."}), 401
    try:
        gone = accounts.set_password(acc["username"], _text(data, "new"), keep_passkeys=True)
    except ValueError as exc:
        return jsonify({"ok": False, "error": str(exc)}), 400
    fresh = accounts.get_user(acc["username"])
    atlas_auth.establish_session(fresh)
    enroll = bool(gone and not fresh.get("mfa_enabled") and atlas_auth.mfa_policy_applies(fresh))
    if enroll:
        session["_mfa_enroll"] = 1
    accounts.audit("password_changed", acc["username"], atlas_auth.client_ip(),
                   (f"passkeys removed: {gone}" if gone else "")
                   + ("; second factor owed" if enroll else ""))
    return jsonify({"ok": True, "passkeysRemoved": gone, "mfaSetupRequired": enroll})


EMAIL_LIMIT = 254


@auth_bp.route("/me/security")
@session_required
def api_me_security():
    import accounts
    import passkeys
    acc = atlas_auth.current_account()
    local = acc.get("source") == "local"
    keys = passkeys.accounts_count(acc)
    return jsonify({
        "ok": True, "source": acc.get("source"), "local": local,
        "password": bool(local and acc.get("password_hash")),
        "mfa_enabled": bool(acc.get("mfa_enabled")),
        "mfa_required": atlas_auth.mfa_policy_applies(acc),
        "backup_codes_left": accounts.count_backup_codes(acc["username"]),
        "backup_codes_total": accounts.BACKUP_CODE_COUNT,
        "passkeys_on": passkeys.for_account(acc), "passkeys": keys,
        "confirmed": bool(local and passkeys.stepped_up(session, acc)),
    })


@auth_bp.route("/me/profile", methods=["POST"])
@same_origin_required
@session_required
def api_me_profile():
    import accounts
    acc = atlas_auth.current_account()
    if acc.get("source") != "local":
        return jsonify({"ok": False, "error":
                        "This account's name and email come from its directory."}), 400
    data = _body()
    display_name = _text(data, "display_name", NAME_LIMIT).strip()
    email = _text(data, "email", EMAIL_LIMIT + 1).strip()
    if len(email) > EMAIL_LIMIT or (email and ("@" not in email or any(c.isspace() for c in email))):
        return jsonify({"ok": False, "error": "That does not look like an email address."}), 400
    accounts.set_profile(acc["username"], display_name=display_name or acc["username"],
                         email=email)
    accounts.audit("profile_changed", acc["username"], atlas_auth.client_ip())
    return jsonify({"ok": True, "display_name": display_name or acc["username"], "email": email})


@auth_bp.route("/mfa/backup-codes", methods=["POST"])
@same_origin_required
@session_required
def api_mfa_backup_codes():
    import accounts
    import passkeys
    acc = atlas_auth.current_account()
    if not (acc.get("mfa_enabled") or passkeys.counts_as_second_factor(acc)):
        return jsonify({"ok": False, "error":
                        "Backup codes go with an authenticator app or a passkey. "
                        "Set one up first."}), 400
    ip = atlas_auth.client_ip()
    if accounts.throttled(acc["username"], ip):
        return _too_many()
    refusal = _reauth_refusal(acc, _body())
    if refusal:
        return refusal
    codes = accounts.generate_backup_codes(acc["username"])
    accounts.audit("backup_codes_renewed", acc["username"], ip)
    return jsonify({"ok": True, "backup_codes": codes})


@auth_bp.route("/sessions/end-others", methods=["POST"])
@same_origin_required
@session_required
def api_end_other_sessions():
    import accounts
    import passkeys
    acc = atlas_auth.current_account()
    stepped = passkeys.stepped_up(session, acc)
    started = session.get("_start")
    accounts.bump_session_epoch(acc["username"])
    atlas_auth.establish_session(accounts.get_user(acc["username"]))
    if started:
        session["_start"] = started
    if stepped:
        passkeys.step_up(session, acc)
    accounts.audit("sessions_ended", acc["username"], atlas_auth.client_ip())
    return jsonify({"ok": True})


@auth_bp.route("/me/emblem", methods=["POST"])
@same_origin_required
@session_required
def api_me_emblem():
    import accounts
    acc = atlas_auth.current_account()
    emblem = _text(_body(), "emblem").strip()
    if len(emblem) > 8:
        return jsonify({"ok": False, "error": "An emblem is a mark, not a "
                        "sentence — 8 characters at most."}), 400
    accounts.set_emblem(acc["username"], emblem)
    return jsonify({"ok": True, "emblem": emblem})


from . import accounts_admin
from . import passkeys_v2

bp.register_blueprint(auth_bp)
