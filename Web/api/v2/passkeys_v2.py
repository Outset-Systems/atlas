import logging

from flask import current_app, jsonify, session

import atlas_auth

from . import _body
from .accounts_v2 import (_enroll_pending_user, _reauth_refusal, _too_many, auth_bp,
                          same_origin_required, session_required)

log = logging.getLogger("atlas.api.v2")

_SIGN_IN_FAIL = "That passkey did not sign you in."
_LOCAL_ONLY = ("Passkeys are for this Atlas's own accounts. A directory or single "
               "sign-on account signs in through its directory.")


def _off():
    return jsonify({"ok": False, "error": "Passkeys are not available on this Atlas."}), 404



@auth_bp.route("/passkey/options", methods=["POST"])
@same_origin_required
def api_passkey_options():
    import accounts
    import passkeys
    if not passkeys.enabled():
        return _off()
    if accounts.throttled(None, atlas_auth.client_ip()):
        return _too_many()
    return jsonify(passkeys.sign_in_options(session))


@auth_bp.route("/passkey/verify", methods=["POST"])
@same_origin_required
def api_passkey_verify():
    import accounts
    import passkeys
    if not passkeys.enabled():
        return _off()
    ip = atlas_auth.client_ip()
    if accounts.throttled(None, ip):
        return _too_many()
    entry = passkeys.take(session, passkeys.SIGN_IN)
    cred = _body().get("credential")
    cred_id = str(cred.get("id") or "")[:1400] if isinstance(cred, dict) else ""
    key = accounts.get_passkey(cred_id) if cred_id else None
    acc = accounts.get_user_by_id(key["user_id"]) if key else None
    who = acc["username"] if acc else None
    if who and accounts.throttled(who, ip):
        accounts.audit("login_locked", who, ip, "passkey")
        return _too_many()
    try:
        checked = passkeys.verify_sign_in(cred, entry, key, acc, current_app.secret_key)
        if acc.get("source") != "local":
            raise passkeys.Refused("not a local account")
        if not acc.get("active"):
            raise passkeys.Refused("inactive")
        if not passkeys.enabled():
            raise passkeys.Refused("passkeys off")
    except passkeys.Refused as exc:
        accounts.record_failure(who, ip)
        accounts.audit("login_fail", who or "", ip, f"passkey: {exc}")
        return jsonify({"ok": False, "error": _SIGN_IN_FAIL}), 401
    accounts.touch_passkey(key["id"], checked.new_sign_count, checked.credential_backed_up)
    atlas_auth.finish_primary_login(acc, "passkey", ip, strong=True)
    return jsonify({"ok": True, "mfa_required": False, "is_admin": bool(acc.get("is_admin"))})



def _register_subject():
    import accounts
    acc = atlas_auth.current_account()
    if acc:
        return acc, False
    pending = _enroll_pending_user()
    if pending:
        return accounts.get_user(pending), True
    return None, False


def _proof_refusal(acc, data, enrolling):
    if enrolling:
        return None
    return _reauth_refusal(acc, data)


@auth_bp.route("/passkey/register/options", methods=["POST"])
@same_origin_required
def api_passkey_register_options():
    import accounts
    import passkeys
    if not passkeys.enabled():
        return _off()
    acc, enrolling = _register_subject()
    if not acc:
        return jsonify({"ok": False, "error": "Sign in first."}), 401
    if acc.get("source") != "local":
        return jsonify({"ok": False, "error": _LOCAL_ONLY}), 403
    ip = atlas_auth.client_ip()
    if accounts.throttled(acc["username"], ip):
        return _too_many()
    data = _body()
    refusal = _proof_refusal(acc, data, enrolling)
    if refusal:
        accounts.audit("passkey_add_refused", acc["username"], ip)
        return refusal
    if accounts.count_passkeys(acc["id"]) >= passkeys.MAX_PASSKEYS:
        return jsonify({"ok": False, "error":
                        f"An account holds at most {passkeys.MAX_PASSKEYS} passkeys."}), 400
    name = data.get("name") if isinstance(data.get("name"), str) else ""
    return jsonify(passkeys.registration_options(acc, session, current_app.secret_key, name))


@auth_bp.route("/passkey/register/verify", methods=["POST"])
@same_origin_required
def api_passkey_register_verify():
    import accounts
    import passkeys
    if not passkeys.enabled():
        return _off()
    acc, enrolling = _register_subject()
    if not acc:
        return jsonify({"ok": False, "error": "Sign in first."}), 401
    if acc.get("source") != "local":
        return jsonify({"ok": False, "error": _LOCAL_ONLY}), 403
    ip = atlas_auth.client_ip()
    entry = passkeys.take(session, passkeys.REGISTER)
    if entry and entry.get("uid") != acc["id"]:
        entry = None
    try:
        checked = passkeys.verify_registration(_body().get("credential"), entry)
    except passkeys.Refused as exc:
        accounts.audit("passkey_add_failed", acc["username"], ip, str(exc))
        return jsonify({"ok": False, "error": "That passkey could not be added."}), 400
    name = entry.get("name") or ""
    try:
        accounts.add_passkey(
            acc["id"], credential_id=passkeys.credential_text(checked.credential_id),
            public_key=checked.credential_public_key, sign_count=checked.sign_count,
            name=name, backed_up=checked.credential_backed_up, limit=passkeys.MAX_PASSKEYS)
    except ValueError as exc:
        return jsonify({"ok": False, "error": str(exc)}), 400
    accounts.audit("passkey_added", acc["username"], ip, name[:64])
    codes = []
    if not accounts.count_backup_codes(acc["username"]):
        codes = accounts.generate_backup_codes(acc["username"])
        accounts.audit("backup_codes_renewed", acc["username"], ip, "with a first passkey")
    if enrolling:
        session.pop("_mfa_enroll", None)
        atlas_auth.establish_session(accounts.get_user(acc["username"]))
        accounts.touch_login(acc["username"])
    return jsonify({"ok": True, "backup_codes": codes})



def _row(key):
    return {"id": key["id"], "name": key["name"], "created": key["created"],
            "last_used": key["last_used"], "backed_up": bool(key["backed_up"])}


@auth_bp.route("/passkey/list")
@session_required
def api_passkey_list():
    import accounts
    import passkeys
    acc = atlas_auth.current_account()
    local = acc.get("source") == "local"
    keys = accounts.list_passkeys(acc["id"]) if local else []
    return jsonify({"ok": True, "on": passkeys.for_account(acc),
                    "max": passkeys.MAX_PASSKEYS, "passkeys": [_row(k) for k in keys]})


@auth_bp.route("/passkey/remove", methods=["POST"])
@same_origin_required
@session_required
def api_passkey_remove():
    import accounts
    acc = atlas_auth.current_account()
    if acc.get("source") != "local":
        return jsonify({"ok": False, "error": _LOCAL_ONLY}), 403
    ip = atlas_auth.client_ip()
    if accounts.throttled(acc["username"], ip):
        return _too_many()
    data = _body()
    try:
        wanted = int(data.get("id"))
    except (TypeError, ValueError):
        return jsonify({"ok": False, "error": "Which passkey?"}), 400
    keys = accounts.list_passkeys(acc["id"])
    target = next((k for k in keys if k["id"] == wanted), None)
    if not target:
        return jsonify({"ok": False, "error": "No such passkey on this account."}), 404
    refusal = _proof_refusal(acc, data, False)
    if refusal:
        accounts.audit("passkey_remove_refused", acc["username"], ip)
        return refusal
    if len(keys) <= 1:
        if not acc.get("password_hash"):
            return jsonify({"ok": False, "error":
                            "This passkey is the only way into the account, so it stays."}), 403
        if not acc.get("mfa_enabled") and atlas_auth.mfa_policy_applies(acc):
            return jsonify({"ok": False, "error":
                            "This passkey is the account's second factor, and this Atlas "
                            "requires one (ATLAS_MFA_REQUIRED). Add another first."}), 403
    import passkeys
    stepped = passkeys.stepped_up(session, acc)
    accounts.remove_passkey(acc["id"], wanted)
    if len(keys) <= 1 and not acc.get("mfa_enabled"):
        accounts.delete_backup_codes(acc["username"])
    started = session.get("_start")
    atlas_auth.establish_session(accounts.get_user(acc["username"]))
    if started:
        session["_start"] = started
    if stepped and len(keys) > 1:
        passkeys.step_up(session, acc)
    accounts.audit("passkey_removed", acc["username"], ip, target["name"][:64])
    return jsonify({"ok": True})



@auth_bp.route("/passkey/confirm/options", methods=["POST"])
@same_origin_required
@session_required
def api_passkey_confirm_options():
    import accounts
    import passkeys
    if not passkeys.enabled():
        return _off()
    acc = atlas_auth.current_account()
    if not passkeys.for_account(acc):
        return jsonify({"ok": False, "error": _LOCAL_ONLY}), 403
    if accounts.throttled(acc["username"], atlas_auth.client_ip()):
        return _too_many()
    try:
        return jsonify(passkeys.confirm_options(acc, session))
    except passkeys.Refused:
        return jsonify({"ok": False, "error": "This account has no passkey yet."}), 400


@auth_bp.route("/passkey/confirm", methods=["POST"])
@same_origin_required
@session_required
def api_passkey_confirm():
    import accounts
    import passkeys
    if not passkeys.enabled():
        return _off()
    acc = atlas_auth.current_account()
    ip = atlas_auth.client_ip()
    if accounts.throttled(acc["username"], ip):
        return _too_many()
    entry = passkeys.take(session, passkeys.CONFIRM)
    if entry and entry.get("uid") != acc["id"]:
        entry = None
    cred = _body().get("credential")
    cred_id = str(cred.get("id") or "")[:1400] if isinstance(cred, dict) else ""
    key = accounts.get_passkey(cred_id) if cred_id else None
    if key and key["user_id"] != acc["id"]:
        key = None
    try:
        checked = passkeys.verify_sign_in(cred, entry, key, acc, current_app.secret_key)
    except passkeys.Refused as exc:
        accounts.record_failure(acc["username"], ip)
        accounts.audit("confirm_fail", acc["username"], ip, f"passkey: {exc}")
        return jsonify({"ok": False, "error": "That passkey did not confirm it is you."}), 401
    accounts.touch_passkey(key["id"], checked.new_sign_count, checked.credential_backed_up)
    passkeys.step_up(session, acc)
    accounts.audit("confirm_ok", acc["username"], ip, "passkey")
    return jsonify({"ok": True, "for_seconds": passkeys.STEP_UP_S})
