import errno
import hashlib
import hmac
import ipaddress
import secrets
import socket
import struct
import time
from dataclasses import dataclass

from cryptography.hazmat.primitives.ciphers import Cipher, algorithms, modes

import watch

from .wire import CredentialRefused, Refused


PDU_GET = 0xA0
PDU_GETNEXT = 0xA1
PDU_RESPONSE = 0xA2
PDU_GETBULK = 0xA5
PDU_REPORT = 0xA8

TAG_INTEGER = 0x02
TAG_OCTET_STRING = 0x04
TAG_NULL = 0x05
TAG_OID = 0x06
TAG_SEQUENCE = 0x30
TAG_IPADDRESS = 0x40
TAG_COUNTER32 = 0x41
TAG_GAUGE32 = 0x42
TAG_TIMETICKS = 0x43
TAG_OPAQUE = 0x44
TAG_COUNTER64 = 0x46
TAG_NO_SUCH_OBJECT = 0x80
TAG_NO_SUCH_INSTANCE = 0x81
TAG_END_OF_MIB_VIEW = 0x82

USM_UNSUPPORTED_SEC_LEVEL = (1, 3, 6, 1, 6, 3, 15, 1, 1, 1, 0)
USM_NOT_IN_TIME_WINDOWS = (1, 3, 6, 1, 6, 3, 15, 1, 1, 2, 0)
USM_UNKNOWN_USER = (1, 3, 6, 1, 6, 3, 15, 1, 1, 3, 0)
USM_UNKNOWN_ENGINE_ID = (1, 3, 6, 1, 6, 3, 15, 1, 1, 4, 0)
USM_WRONG_DIGESTS = (1, 3, 6, 1, 6, 3, 15, 1, 1, 5, 0)
USM_DECRYPTION_ERRORS = (1, 3, 6, 1, 6, 3, 15, 1, 1, 6, 0)


MAX_PACKET_BYTES = 16384
MAX_BER_DEPTH = 16
PER_PACKET_TIMEOUT_S = 2.5
RETRIES = 1
PER_DEVICE_BUDGET_S = 15.0
MAX_REPETITIONS = 25
MAX_VARBINDS_PER_DEVICE = 6000
MAX_REQUESTS_PER_DEVICE = 300

_BROADCAST_V4 = ipaddress.IPv4Address("255.255.255.255")



class _Sentinel:
    def __init__(self, name):
        self.name = name

    def __repr__(self):
        return self.name


NO_SUCH_OBJECT = _Sentinel("NO_SUCH_OBJECT")
NO_SUCH_INSTANCE = _Sentinel("NO_SUCH_INSTANCE")
END_OF_MIB_VIEW = _Sentinel("END_OF_MIB_VIEW")


class IpAddress(str):
    pass


class SnmpError(Refused):
    pass


class SnmpRefusedAddress(SnmpError):
    pass


class SnmpTimeout(SnmpError):
    pass


class SnmpMalformed(SnmpError):
    pass


class AuthError(SnmpError):
    pass


class PrivError(SnmpError):
    pass


@dataclass(frozen=True)
class V3Credentials:
    user: str
    auth_proto: str = "sha256"
    auth_pass: str = ""
    priv_proto: str = "aes128"
    priv_pass: str = ""


@dataclass
class SnmpMessage:
    version: int
    pdu_tag: int
    request_id: int
    error_status: int
    error_index: int
    varbinds: list
    community: bytes = b""
    msg_id: int = 0
    engine_id: bytes = b""
    engine_boots: int = 0
    engine_time: int = 0
    max_repetitions: int = 0
    authenticated: bool = False
    encrypted: bool = False



_AUTH_SPEC = {
    "sha1": (hashlib.sha1, 12),
    "sha256": (hashlib.sha256, 24),
}


def password_to_key(password, algo="sha256"):
    if algo not in _AUTH_SPEC:
        raise SnmpError(f"Unsupported SNMPv3 auth algorithm: {algo}")
    pw = password.encode("utf-8") if isinstance(password, str) else bytes(password)
    if not pw:
        raise SnmpError("SNMPv3 passphrase cannot be empty.")
    hasher = _AUTH_SPEC[algo][0]()
    chunk = pw * max(1, 65536 // len(pw))
    remaining = 1048576
    while remaining > 0:
        take = min(len(chunk), remaining)
        hasher.update(chunk[:take])
        remaining -= take
    return hasher.digest()


def localize_key(password, engine_id, algo="sha256"):
    ku = password_to_key(password, algo)
    eid = bytes(engine_id)
    return _AUTH_SPEC[algo][0](ku + eid + ku).digest()


def _auth_mac(kul, msg_zeroed, algo="sha256"):
    hash_fn, tag_len = _AUTH_SPEC[algo]
    return hmac.new(kul, msg_zeroed, hash_fn).digest()[:tag_len]


def _aes_ecb_block(key, block):
    enc = Cipher(algorithms.AES(key), modes.ECB()).encryptor()
    return enc.update(block) + enc.finalize()


def aes_cfb128_encrypt(key, iv, plaintext):
    if len(key) != 16 or len(iv) != 16:
        raise PrivError("AES-128-CFB requires a 16-byte key and 16-byte IV.")
    out = bytearray()
    feedback = iv
    for i in range(0, len(plaintext), 16):
        stream = _aes_ecb_block(key, feedback)
        chunk = plaintext[i:i + 16]
        cipher_block = bytes(a ^ b for a, b in zip(chunk, stream))
        out.extend(cipher_block)
        feedback = cipher_block
    return bytes(out)


def aes_cfb128_decrypt(key, iv, ciphertext):
    if len(key) != 16 or len(iv) != 16:
        raise PrivError("AES-128-CFB requires a 16-byte key and 16-byte IV.")
    out = bytearray()
    feedback = iv
    for i in range(0, len(ciphertext), 16):
        stream = _aes_ecb_block(key, feedback)
        chunk = ciphertext[i:i + 16]
        out.extend(a ^ b for a, b in zip(chunk, stream))
        feedback = chunk
    return bytes(out)



def _ber_len(n):
    if n < 0x80:
        return bytes([n])
    raw = n.to_bytes((n.bit_length() + 7) // 8, "big")
    return bytes([0x80 | len(raw)]) + raw


def _tlv(tag, body):
    return bytes([tag]) + _ber_len(len(body)) + body


def _enc_int(value, tag=TAG_INTEGER, unsigned=False):
    value = int(value)
    if unsigned:
        if value < 0:
            raise SnmpError("Unsigned SNMP integer cannot be negative.")
        if value == 0:
            raw = b"\x00"
        else:
            raw = value.to_bytes((value.bit_length() + 7) // 8, "big")
            if raw[0] & 0x80:
                raw = b"\x00" + raw
        return _tlv(tag, raw)
    if value == 0:
        return _tlv(tag, b"\x00")
    length = (value.bit_length() + 8) // 8
    raw = value.to_bytes(length, "big", signed=True)
    while len(raw) > 1 and ((raw[0] == 0x00 and not (raw[1] & 0x80)) or (raw[0] == 0xFF and (raw[1] & 0x80))):
        raw = raw[1:]
    return _tlv(tag, raw)


def _enc_oid(oid):
    if isinstance(oid, str):
        oid = tuple(int(p) for p in oid.strip(".").split("."))
    if len(oid) < 2 or oid[0] > 2 or (oid[0] < 2 and oid[1] >= 40):
        raise SnmpError("Invalid OID.")
    out = bytearray([oid[0] * 40 + oid[1]])
    for sub in oid[2:]:
        if sub < 0:
            raise SnmpError("Negative OID subidentifier.")
        if sub == 0:
            out.append(0)
        else:
            parts = []
            v = sub
            while v:
                parts.append(v & 0x7F)
                v >>= 7
            parts.reverse()
            for p in parts[:-1]:
                out.append(p | 0x80)
            out.append(parts[-1])
    return _tlv(TAG_OID, bytes(out))


def _enc_val(val):
    if val is None:
        return _tlv(TAG_NULL, b"")
    if val is NO_SUCH_OBJECT:
        return _tlv(TAG_NO_SUCH_OBJECT, b"")
    if val is NO_SUCH_INSTANCE:
        return _tlv(TAG_NO_SUCH_INSTANCE, b"")
    if val is END_OF_MIB_VIEW:
        return _tlv(TAG_END_OF_MIB_VIEW, b"")
    if isinstance(val, IpAddress):
        return _tlv(TAG_IPADDRESS, ipaddress.IPv4Address(str(val)).packed)
    if isinstance(val, bool):
        return _enc_int(int(val))
    if isinstance(val, int):
        if val >= 2 ** 31:
            return _enc_int(val, tag=TAG_COUNTER64, unsigned=True)
        return _enc_int(val)
    if isinstance(val, (bytes, bytearray)):
        return _tlv(TAG_OCTET_STRING, bytes(val))
    if isinstance(val, str):
        return _tlv(TAG_OCTET_STRING, val.encode("utf-8"))
    if isinstance(val, tuple):
        return _enc_oid(val)
    raise SnmpError(f"Unsupported SNMP value type: {type(val).__name__}")


def _enc_pdu(pdu_tag, req_id, err_or_nonrep, idx_or_maxrep, varbinds):
    if pdu_tag not in (PDU_GET, PDU_GETNEXT, PDU_RESPONSE, PDU_GETBULK, PDU_REPORT):
        raise SnmpError("Unsupported SNMP PDU tag.")
    vb_bytes = b"".join(_tlv(TAG_SEQUENCE, _enc_oid(oid) + _enc_val(val)) for oid, val in varbinds)
    body = (
        _enc_int(req_id)
        + _enc_int(err_or_nonrep)
        + _enc_int(idx_or_maxrep)
        + _tlv(TAG_SEQUENCE, vb_bytes)
    )
    return _tlv(pdu_tag, body)


def _ber_decode(buf, pos=0, depth=0):
    if depth > MAX_BER_DEPTH:
        raise SnmpMalformed("BER nesting too deep.")
    n = len(buf)
    if pos >= n:
        raise SnmpMalformed("Truncated BER header.")
    tag = buf[pos]
    pos += 1
    if pos >= n:
        raise SnmpMalformed("Truncated BER length.")
    first_len = buf[pos]
    pos += 1
    if first_len == 0x80:
        raise SnmpMalformed("Indefinite BER length refused.")
    if first_len < 0x80:
        length = first_len
    else:
        num_bytes = first_len & 0x7F
        if num_bytes == 0 or num_bytes > 4 or pos + num_bytes > n:
            raise SnmpMalformed("Invalid BER length.")
        length = int.from_bytes(buf[pos:pos + num_bytes], "big")
        pos += num_bytes
    end = pos + length
    if end > n:
        raise SnmpMalformed("BER value extends past datagram.")
    raw = buf[pos:end]

    if tag == TAG_INTEGER:
        if not raw or len(raw) > 16:
            raise SnmpMalformed("Invalid INTEGER.")
        return tag, int.from_bytes(raw, "big", signed=True), end
    if tag in (TAG_COUNTER32, TAG_GAUGE32, TAG_TIMETICKS, TAG_COUNTER64):
        if not raw or len(raw) > 9:
            raise SnmpMalformed("Invalid unsigned integer.")
        return tag, int.from_bytes(raw, "big", signed=False), end
    if tag in (TAG_OCTET_STRING, TAG_OPAQUE):
        return tag, raw, end
    if tag == TAG_IPADDRESS:
        if len(raw) != 4:
            raise SnmpMalformed("IpAddress must be 4 bytes.")
        return tag, IpAddress(str(ipaddress.IPv4Address(raw))), end
    if tag == TAG_NULL:
        if raw:
            raise SnmpMalformed("Non-empty NULL.")
        return tag, None, end
    if tag == TAG_NO_SUCH_OBJECT:
        return tag, NO_SUCH_OBJECT, end
    if tag == TAG_NO_SUCH_INSTANCE:
        return tag, NO_SUCH_INSTANCE, end
    if tag == TAG_END_OF_MIB_VIEW:
        return tag, END_OF_MIB_VIEW, end
    if tag == TAG_OID:
        if not raw:
            raise SnmpMalformed("Empty OID.")
        first = raw[0]
        if first < 40:
            oid = [0, first]
        elif first < 80:
            oid = [1, first - 40]
        else:
            oid = [2, first - 80]
        i = 1
        while i < len(raw):
            sub = 0
            count = 0
            while True:
                if i >= len(raw) or count > 6:
                    raise SnmpMalformed("Truncated or overlong OID subidentifier.")
                b = raw[i]
                i += 1
                count += 1
                sub = (sub << 7) | (b & 0x7F)
                if not (b & 0x80):
                    break
            oid.append(sub)
        if len(oid) > 128:
            raise SnmpMalformed("OID too long.")
        return tag, tuple(oid), end
    if tag == TAG_SEQUENCE or (tag & 0xE0) == 0xA0:
        items = []
        cur = pos
        while cur < end:
            item_tag, item_val, cur = _ber_decode(buf, cur, depth + 1)
            items.append((item_tag, item_val))
        return tag, items, end
    raise SnmpMalformed(f"Unsupported BER tag 0x{tag:02x}.")


def _parse_pdu(pdu_tag, items):
    if pdu_tag not in (PDU_GET, PDU_GETNEXT, PDU_RESPONSE, PDU_GETBULK, PDU_REPORT):
        raise SnmpMalformed("Unexpected SNMP PDU tag.")
    if not isinstance(items, list) or len(items) != 4:
        raise SnmpMalformed("Invalid SNMP PDU structure.")
    if items[0][0] != TAG_INTEGER or items[1][0] != TAG_INTEGER or items[2][0] != TAG_INTEGER:
        raise SnmpMalformed("Invalid SNMP PDU header integers.")
    if items[3][0] != TAG_SEQUENCE or not isinstance(items[3][1], list):
        raise SnmpMalformed("Invalid VarBindList.")
    req_id = items[0][1]
    err_or_nr = items[1][1]
    idx_or_mr = items[2][1]
    varbinds = []
    for vb_tag, vb_items in items[3][1]:
        if vb_tag != TAG_SEQUENCE or not isinstance(vb_items, list) or len(vb_items) != 2:
            raise SnmpMalformed("Invalid VarBind.")
        if vb_items[0][0] != TAG_OID:
            raise SnmpMalformed("VarBind name is not an OID.")
        if isinstance(vb_items[1][1], list):
            raise SnmpMalformed("VarBind value is a constructed type.")
        varbinds.append((vb_items[0][1], vb_items[1][1]))
    return req_id, err_or_nr, idx_or_mr, varbinds



def _encode_v2c_raw(community, pdu_tag, req_id, err_or_nr, idx_or_mr, varbinds):
    comm = community.encode("utf-8") if isinstance(community, str) else bytes(community)
    body = _enc_int(1) + _tlv(TAG_OCTET_STRING, comm) + _enc_pdu(pdu_tag, req_id, err_or_nr, idx_or_mr, varbinds)
    return _tlv(TAG_SEQUENCE, body)


def _encode_v3_discovery(msg_id, req_id):
    hdr = _tlv(TAG_SEQUENCE, _enc_int(msg_id) + _enc_int(MAX_PACKET_BYTES) + _tlv(TAG_OCTET_STRING, b"\x04") + _enc_int(3))
    usm = _tlv(TAG_SEQUENCE, _tlv(TAG_OCTET_STRING, b"") + _enc_int(0) + _enc_int(0)
               + _tlv(TAG_OCTET_STRING, b"") + _tlv(TAG_OCTET_STRING, b"") + _tlv(TAG_OCTET_STRING, b""))
    scoped = _tlv(TAG_SEQUENCE, _tlv(TAG_OCTET_STRING, b"") + _tlv(TAG_OCTET_STRING, b"")
                  + _enc_pdu(PDU_GET, req_id, 0, 0, []))
    return _tlv(TAG_SEQUENCE, _enc_int(3) + hdr + _tlv(TAG_OCTET_STRING, usm) + scoped)


def _encode_v3_raw(msg_id, engine_id, boots, engine_time, v3_creds, pdu_tag, req_id,
                   err_or_nr, idx_or_mr, varbinds, reportable=False):
    use_priv = v3_creds.priv_proto == "aes128"
    flags = 0x03 if use_priv else 0x01
    if reportable:
        flags |= 0x04
    hdr = _tlv(TAG_SEQUENCE, _enc_int(msg_id) + _enc_int(MAX_PACKET_BYTES)
               + _tlv(TAG_OCTET_STRING, bytes([flags])) + _enc_int(3))
    scoped = _tlv(TAG_SEQUENCE, _tlv(TAG_OCTET_STRING, engine_id) + _tlv(TAG_OCTET_STRING, b"")
                  + _enc_pdu(pdu_tag, req_id, err_or_nr, idx_or_mr, varbinds))
    if use_priv:
        salt = secrets.token_bytes(8)
        priv_kul = localize_key(v3_creds.priv_pass, engine_id, v3_creds.auth_proto)
        iv = struct.pack("!II", boots & 0xFFFFFFFF, engine_time & 0xFFFFFFFF) + salt
        pdu_part = _tlv(TAG_OCTET_STRING, aes_cfb128_encrypt(priv_kul[:16], iv, scoped))
    else:
        salt = b""
        pdu_part = scoped

    auth_len = _AUTH_SPEC[v3_creds.auth_proto][1]
    auth_kul = localize_key(v3_creds.auth_pass, engine_id, v3_creds.auth_proto)

    def build(auth_bytes):
        usm = _tlv(TAG_SEQUENCE,
                   _tlv(TAG_OCTET_STRING, engine_id)
                   + _enc_int(boots)
                   + _enc_int(engine_time)
                   + _tlv(TAG_OCTET_STRING, v3_creds.user.encode("utf-8"))
                   + _tlv(TAG_OCTET_STRING, auth_bytes)
                   + _tlv(TAG_OCTET_STRING, salt))
        return _tlv(TAG_SEQUENCE, _enc_int(3) + hdr + _tlv(TAG_OCTET_STRING, usm) + pdu_part)

    zero_msg = build(bytes(auth_len))
    mac = _auth_mac(auth_kul, zero_msg, v3_creds.auth_proto)
    return build(mac)


def _encode_v3_report(msg_id, engine_id, boots, engine_time, req_id, report_oid, count, v3_creds=None):
    if v3_creds is not None:
        return _encode_v3_raw(
            msg_id, engine_id, boots, engine_time,
            V3Credentials(v3_creds.user, v3_creds.auth_proto, v3_creds.auth_pass, "none", ""),
            PDU_REPORT, req_id, 0, 0, [(report_oid, count)],
        )
    hdr = _tlv(TAG_SEQUENCE, _enc_int(msg_id) + _enc_int(MAX_PACKET_BYTES) + _tlv(TAG_OCTET_STRING, b"\x00") + _enc_int(3))
    usm = _tlv(TAG_SEQUENCE, _tlv(TAG_OCTET_STRING, engine_id) + _enc_int(boots) + _enc_int(engine_time)
               + _tlv(TAG_OCTET_STRING, b"") + _tlv(TAG_OCTET_STRING, b"") + _tlv(TAG_OCTET_STRING, b""))
    scoped = _tlv(TAG_SEQUENCE, _tlv(TAG_OCTET_STRING, engine_id) + _tlv(TAG_OCTET_STRING, b"")
                  + _enc_pdu(PDU_REPORT, req_id, 0, 0, [(report_oid, count)]))
    return _tlv(TAG_SEQUENCE, _enc_int(3) + hdr + _tlv(TAG_OCTET_STRING, usm) + scoped)


def _zero_auth_params(raw, auth_params):
    idx = raw.find(auth_params)
    if idx < 0:
        raise SnmpMalformed("Could not locate auth parameters in v3 packet.")
    return raw[:idx] + bytes(len(auth_params)) + raw[idx + len(auth_params):]


def decode_message(data, *, v3_creds=None):
    if not isinstance(data, (bytes, bytearray)) or not data:
        raise SnmpMalformed("Empty SNMP datagram.")
    if len(data) > MAX_PACKET_BYTES:
        raise SnmpMalformed("Oversized SNMP datagram.")
    data = bytes(data)
    top_tag, top_items, end = _ber_decode(data, 0, 0)
    if end != len(data) or top_tag != TAG_SEQUENCE or not isinstance(top_items, list) or len(top_items) < 3:
        raise SnmpMalformed("Invalid top-level SNMP message.")
    if top_items[0][0] != TAG_INTEGER:
        raise SnmpMalformed("Invalid SNMP version field.")
    version = top_items[0][1]

    if version == 1:
        if len(top_items) != 3 or top_items[1][0] != TAG_OCTET_STRING:
            raise SnmpMalformed("Invalid SNMPv2c message.")
        community = top_items[1][1]
        pdu_tag, pdu_items = top_items[2]
        req_id, err, idx, vbs = _parse_pdu(pdu_tag, pdu_items)
        return SnmpMessage(
            version=1, pdu_tag=pdu_tag, request_id=req_id,
            error_status=0 if pdu_tag == PDU_GETBULK else err,
            error_index=0 if pdu_tag == PDU_GETBULK else idx,
            varbinds=vbs, community=community,
            max_repetitions=idx if pdu_tag == PDU_GETBULK else 0,
        )

    if version != 3 or len(top_items) != 4:
        raise SnmpMalformed("Unsupported SNMP version.")

    hdr_tag, hdr_items = top_items[1]
    if hdr_tag != TAG_SEQUENCE or not isinstance(hdr_items, list) or len(hdr_items) != 4:
        raise SnmpMalformed("Invalid SNMPv3 msgGlobalData.")
    if hdr_items[0][0] != TAG_INTEGER or hdr_items[2][0] != TAG_OCTET_STRING or len(hdr_items[2][1]) != 1 or hdr_items[3][0] != TAG_INTEGER:
        raise SnmpMalformed("Invalid SNMPv3 header fields.")
    if hdr_items[3][1] != 3:
        raise SnmpMalformed("Only USM (security model 3) is supported.")
    msg_id = hdr_items[0][1]
    flags = hdr_items[2][1][0]
    has_auth = bool(flags & 0x01)
    has_priv = bool(flags & 0x02)
    if has_priv and not has_auth:
        raise SnmpMalformed("SNMPv3 priv without auth is illegal.")

    if top_items[2][0] != TAG_OCTET_STRING:
        raise SnmpMalformed("Invalid SNMPv3 msgSecurityParameters.")
    usm_raw = top_items[2][1]
    usm_tag, usm_items, usm_end = _ber_decode(usm_raw, 0, 1)
    if usm_end != len(usm_raw) or usm_tag != TAG_SEQUENCE or not isinstance(usm_items, list) or len(usm_items) != 6:
        raise SnmpMalformed("Invalid USM security parameters.")
    if (usm_items[0][0] != TAG_OCTET_STRING or usm_items[1][0] != TAG_INTEGER
            or usm_items[2][0] != TAG_INTEGER or usm_items[3][0] != TAG_OCTET_STRING
            or usm_items[4][0] != TAG_OCTET_STRING or usm_items[5][0] != TAG_OCTET_STRING):
        raise SnmpMalformed("Invalid USM field types.")
    engine_id = usm_items[0][1]
    engine_boots = usm_items[1][1]
    engine_time = usm_items[2][1]
    auth_params = usm_items[4][1]
    priv_params = usm_items[5][1]

    if has_auth:
        if v3_creds is None or not engine_id:
            raise AuthError("Authenticated SNMPv3 packet received without credentials.")
        expected_len = _AUTH_SPEC[v3_creds.auth_proto][1]
        if len(auth_params) != expected_len:
            raise AuthError("Unexpected SNMPv3 auth MAC length.")
        kul = localize_key(v3_creds.auth_pass, engine_id, v3_creds.auth_proto)
        zeroed = _zero_auth_params(data, auth_params)
        want_mac = _auth_mac(kul, zeroed, v3_creds.auth_proto)
        if not hmac.compare_digest(auth_params, want_mac):
            raise AuthError("SNMPv3 HMAC verification failed.")

    data_tag, data_val = top_items[3]
    if has_priv:
        if v3_creds is None or v3_creds.priv_proto != "aes128" or data_tag != TAG_OCTET_STRING or len(priv_params) != 8:
            raise PrivError("Cannot decrypt SNMPv3 packet.")
        priv_kul = localize_key(v3_creds.priv_pass, engine_id, v3_creds.auth_proto)
        iv = struct.pack("!II", engine_boots & 0xFFFFFFFF, engine_time & 0xFFFFFFFF) + priv_params
        plain = aes_cfb128_decrypt(priv_kul[:16], iv, data_val)
        try:
            sp_tag, sp_items, _ = _ber_decode(plain, 0, 1)
        except SnmpMalformed as e:
            raise PrivError("SNMPv3 decrypted payload is not valid BER.") from e
        if sp_tag != TAG_SEQUENCE:
            raise PrivError("SNMPv3 decrypted payload is not a ScopedPDU.")
    else:
        if data_tag != TAG_SEQUENCE:
            raise SnmpMalformed("SNMPv3 ScopedPDU is not a SEQUENCE.")
        sp_items = data_val

    if not isinstance(sp_items, list) or len(sp_items) != 3:
        raise SnmpMalformed("Invalid SNMPv3 ScopedPDU.")
    if sp_items[0][0] != TAG_OCTET_STRING or sp_items[1][0] != TAG_OCTET_STRING:
        raise SnmpMalformed("Invalid ScopedPDU context fields.")
    pdu_tag, pdu_items = sp_items[2]
    req_id, err, idx, vbs = _parse_pdu(pdu_tag, pdu_items)
    return SnmpMessage(
        version=3, pdu_tag=pdu_tag, request_id=req_id,
        error_status=0 if pdu_tag == PDU_GETBULK else err,
        error_index=0 if pdu_tag == PDU_GETBULK else idx,
        varbinds=vbs, msg_id=msg_id, engine_id=engine_id,
        engine_boots=engine_boots, engine_time=engine_time,
        max_repetitions=idx if pdu_tag == PDU_GETBULK else 0,
        authenticated=has_auth, encrypted=has_priv,
    )



def _is_refused_ip(ip):
    return watch._refused_ip(ip) or ip == _BROADCAST_V4


def pin_target(host, port=161):
    text = str(host or "").strip().strip("[]")
    if not text or not isinstance(port, int) or isinstance(port, bool) or not (1 <= port <= 65535):
        raise SnmpRefusedAddress("That address is not one Atlas will ask.")
    if watch.refused_host(text):
        raise SnmpRefusedAddress("That address is not one Atlas will ask.")
    try:
        lit = ipaddress.ip_address(text.split("%", 1)[0])
        if _is_refused_ip(lit):
            raise SnmpRefusedAddress("That address is not one Atlas will ask.")
    except ValueError:
        pass
    try:
        infos = socket.getaddrinfo(text, port, type=socket.SOCK_DGRAM)
    except OSError as e:
        raise SnmpTimeout(f"Could not resolve address ({type(e).__name__}).") from None
    chosen = None
    for fam, _, _, _, sockaddr in infos:
        if fam not in (socket.AF_INET, socket.AF_INET6):
            continue
        addr = str(sockaddr[0]).split("%", 1)[0]
        try:
            ip = ipaddress.ip_address(addr)
        except ValueError:
            continue
        if _is_refused_ip(ip):
            raise SnmpRefusedAddress("That address is not one Atlas will ask.")
        if chosen is None:
            chosen = (fam, str(ip), port)
    if chosen is None:
        raise SnmpRefusedAddress("That address is not one Atlas will ask.")
    return chosen


def _same_peer(peer, pinned_ip, pinned_port):
    if not peer or len(peer) < 2:
        return False
    peer_ip = str(peer[0]).split("%", 1)[0]
    try:
        return ipaddress.ip_address(peer_ip) == ipaddress.ip_address(pinned_ip) and int(peer[1]) == pinned_port
    except ValueError:
        return False



def _timeout_sentence(version):
    if version == "v2c":
        return ("Did not answer in time. A wrong address, a firewall drop, SNMP turned off, "
                "or a wrong community string all look the same on UDP.")
    return ("Did not answer in time. A wrong address, a firewall drop, or SNMP turned off "
            "all look the same on UDP.")


class SnmpClient:

    def __init__(self, host, port=161, *, version="v3", community="", v3=None,
                 timeout=PER_PACKET_TIMEOUT_S, retries=RETRIES,
                 budget=PER_DEVICE_BUDGET_S, max_varbinds=MAX_VARBINDS_PER_DEVICE,
                 max_requests=MAX_REQUESTS_PER_DEVICE):
        if version not in ("v3", "v2c"):
            raise SnmpError("SNMP version must be v3 or v2c.")
        if version == "v3" and not isinstance(v3, V3Credentials):
            raise SnmpError("SNMPv3 requires credentials.")
        if version == "v2c" and not community:
            raise SnmpError("SNMPv2c requires a community string.")
        self.host = host
        self.port = int(port)
        self.version = version
        self.community = community
        self.v3 = v3
        self.timeout = float(timeout)
        self.retries = int(retries)
        self.budget = float(budget)
        self.max_varbinds = int(max_varbinds)
        self.max_requests = int(max_requests)

        self.pinned_ip = ""
        self._family = None
        self._sock = None
        self._deadline = 0.0
        self._varbinds_seen = 0
        self._requests_sent = 0
        self._engine_id = b""
        self._engine_boots = 0
        self._engine_time = 0
        self._engine_synced_at = 0.0
        self._resynced = False
        self.partial = False
        self.partial_reason = ""

    def __enter__(self):
        self._family, self.pinned_ip, self.port = pin_target(self.host, self.port)
        self._sock = socket.socket(self._family, socket.SOCK_DGRAM)
        self._sock.connect((self.pinned_ip, self.port))
        self._deadline = time.monotonic() + self.budget
        return self

    def __exit__(self, exc_type, exc, tb):
        self.close()

    def close(self):
        if self._sock is not None:
            try:
                self._sock.close()
            except OSError:
                pass
            self._sock = None

    def _next_id(self):
        return secrets.randbits(31) or 1

    def _cur_engine_time(self):
        elapsed = int(max(0.0, time.monotonic() - self._engine_synced_at))
        return self._engine_time + elapsed

    def _send_and_recv(self, packet, expect_req_id, expect_msg_id=None, accept_report=False):
        if self._requests_sent >= self.max_requests:
            self.partial = True
            self.partial_reason = "request limit reached"
            return None
        attempts = self.retries + 1
        last_malformed = False
        for _ in range(attempts):
            now = time.monotonic()
            if now >= self._deadline:
                self.partial = True
                self.partial_reason = "time budget reached"
                return None
            self._requests_sent += 1
            try:
                self._sock.send(packet)
            except OSError:
                raise SnmpTimeout(_timeout_sentence(self.version)) from None
            pkt_deadline = min(now + self.timeout, self._deadline)
            while True:
                left = pkt_deadline - time.monotonic()
                if left <= 0:
                    break
                self._sock.settimeout(left)
                try:
                    raw, peer = self._sock.recvfrom(MAX_PACKET_BYTES + 1)
                except socket.timeout:
                    break
                except OSError as e:
                    if getattr(e, "winerror", None) == 10040 or e.errno == getattr(errno, "EMSGSIZE", -1):
                        raise SnmpMalformed("It answered with an oversized packet.") from None
                    raise SnmpTimeout(_timeout_sentence(self.version)) from None
                if peer and not _same_peer(peer, self.pinned_ip, self.port):
                    continue
                if len(raw) > MAX_PACKET_BYTES:
                    raise SnmpMalformed("It answered with an oversized packet.")
                try:
                    msg = decode_message(
                        raw, v3_creds=self.v3 if (self.version == "v3" and self._engine_id) else None,
                    )
                except (AuthError, PrivError) as e:
                    raise CredentialRefused(
                        "The device answered, but the SNMPv3 authentication or privacy check failed."
                    ) from e
                except SnmpMalformed:
                    last_malformed = True
                    break

                if self.version == "v2c" and msg.version != 1:
                    continue
                if self.version == "v3" and msg.version != 3:
                    continue
                if expect_msg_id is not None and msg.msg_id != expect_msg_id:
                    continue
                if msg.pdu_tag == PDU_REPORT and accept_report:
                    return msg
                if msg.pdu_tag == PDU_RESPONSE and msg.request_id == expect_req_id:
                    if self.version == "v3" and not self._answer_is_protected(msg):
                        continue
                    return msg
                continue
        if last_malformed:
            raise SnmpMalformed("It answered, but not with valid SNMP. Check the address and port (default 161).")
        raise SnmpTimeout(_timeout_sentence(self.version))

    def _answer_is_protected(self, msg):
        if not msg.authenticated:
            return False
        return msg.encrypted or self.v3.priv_proto != "aes128"

    def _discover_v3(self):
        if self._engine_id:
            return
        msg_id = self._next_id()
        req_id = self._next_id()
        pkt = _encode_v3_discovery(msg_id, req_id)
        rep = self._send_and_recv(pkt, req_id, expect_msg_id=msg_id, accept_report=True)
        if rep is None or not rep.engine_id:
            raise SnmpMalformed("The device did not provide an SNMPv3 engine ID.")
        self._engine_id = rep.engine_id
        self._engine_boots = rep.engine_boots
        self._engine_time = rep.engine_time
        self._engine_synced_at = time.monotonic()

    def _handle_v3_report(self, rep):
        oids = {oid for oid, _ in rep.varbinds}
        if USM_UNKNOWN_USER in oids:
            raise CredentialRefused("The device answered and refused the SNMPv3 user name.")
        if USM_WRONG_DIGESTS in oids:
            raise CredentialRefused("The device answered and refused the SNMPv3 authentication passphrase or hash algorithm.")
        if USM_DECRYPTION_ERRORS in oids or USM_UNSUPPORTED_SEC_LEVEL in oids:
            raise CredentialRefused("The device answered, but the SNMPv3 privacy passphrase or encryption setting did not match.")
        if (USM_NOT_IN_TIME_WINDOWS in oids and not self._resynced and rep.engine_id
                and rep.authenticated):
            self._resynced = True
            self._engine_id = rep.engine_id
            self._engine_boots = rep.engine_boots
            self._engine_time = rep.engine_time
            self._engine_synced_at = time.monotonic()
            return True
        raise SnmpMalformed("The device answered with an unexpected SNMPv3 report.")

    def _exchange(self, pdu_tag, err_or_nr, idx_or_mr, varbinds):
        if self.version == "v2c":
            req_id = self._next_id()
            pkt = _encode_v2c_raw(self.community, pdu_tag, req_id, err_or_nr, idx_or_mr, varbinds)
            return self._send_and_recv(pkt, req_id)
        self._discover_v3()
        for _ in range(2):
            msg_id = self._next_id()
            req_id = self._next_id()
            pkt = _encode_v3_raw(
                msg_id, self._engine_id, self._engine_boots, self._cur_engine_time(),
                self.v3, pdu_tag, req_id, err_or_nr, idx_or_mr, varbinds, reportable=True,
            )
            rep = self._send_and_recv(pkt, req_id, expect_msg_id=msg_id, accept_report=True)
            if rep is None:
                return None
            if rep.pdu_tag == PDU_REPORT:
                if self._handle_v3_report(rep):
                    continue
            return rep
        raise SnmpMalformed("The device kept reporting an SNMPv3 time-window mismatch.")

    def get(self, oids):
        if not oids:
            return {}
        rep = self._exchange(PDU_GET, 0, 0, [(oid, None) for oid in oids])
        if rep is None:
            return {}
        out = {}
        for oid, val in rep.varbinds:
            self._varbinds_seen += 1
            if val not in (NO_SUCH_OBJECT, NO_SUCH_INSTANCE, END_OF_MIB_VIEW):
                out[oid] = val
        return out

    def walk(self, prefix_oid):
        prefix = tuple(prefix_oid)
        cur = prefix
        out = []
        max_rep = MAX_REPETITIONS
        use_next = False
        while True:
            if time.monotonic() >= self._deadline:
                self.partial = True
                self.partial_reason = "time budget reached"
                break
            if self._varbinds_seen >= self.max_varbinds:
                self.partial = True
                self.partial_reason = "varbind limit reached"
                break
            if use_next:
                rep = self._exchange(PDU_GETNEXT, 0, 0, [(cur, None)])
            else:
                rep = self._exchange(PDU_GETBULK, 0, max_rep, [(cur, None)])
            if rep is None:
                break
            if rep.error_status == 1 and not use_next:
                if max_rep > 5:
                    max_rep = 5
                else:
                    use_next = True
                continue
            if rep.error_status != 0 or not rep.varbinds:
                break

            progressed = False
            stopped = False
            for oid, val in rep.varbinds:
                if val is END_OF_MIB_VIEW:
                    stopped = True
                    break
                if oid <= cur:
                    self.partial = True
                    self.partial_reason = "non-increasing OID"
                    stopped = True
                    break
                cur = oid
                progressed = True
                if oid[:len(prefix)] != prefix:
                    stopped = True
                    break
                if self._varbinds_seen >= self.max_varbinds:
                    self.partial = True
                    self.partial_reason = "varbind limit reached"
                    stopped = True
                    break
                self._varbinds_seen += 1
                if val not in (NO_SUCH_OBJECT, NO_SUCH_INSTANCE):
                    out.append((oid, val))
            if stopped or not progressed:
                break
        return out
