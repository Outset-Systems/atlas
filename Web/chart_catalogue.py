import envnames

WINDOWS = {
    "1h": (3600, 60),
    "6h": (6 * 3600, 300),
    "24h": (24 * 3600, 900),
    "7d": (7 * 24 * 3600, 3600),
    "21d": (21 * 24 * 3600, 3 * 3600),
    "30d": (30 * 24 * 3600, 6 * 3600),
    "1y": (365 * 24 * 3600, 24 * 3600),
}
DEFAULT_WINDOW = "21d"

_LOKI_MAX_WINDOW = "30d"


_LLM_CONTAINERS = envnames.env("ATLAS_LLM_CONTAINERS")
_LLM_TAG = envnames.env("ATLAS_LLM_LOG_TAG")
_LLM_STREAM = '{container=~"' + _LLM_CONTAINERS + '"}'

SSH_STREAM = '{job="auth"}'
_SSH_START = (r'^(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?(Z|[+-]\d\d:\d\d)|'
              r'[A-Z][a-z]{2} +\d{1,2} \d\d:\d\d:\d\d) \S+ sshd(-session)?\[\d+\]: ')
SSH_SIGN_IN = _SSH_START + r'Accepted \S+ for (?P<user>.+) from \S+ port \d+( |$)'
SSH_ACCEPTED = SSH_STREAM + ' |= "Accepted" |~ `' + SSH_SIGN_IN + '`'
SSH_REFUSED = (SSH_STREAM + ' |= "sshd" |~ `' + _SSH_START +
               r'(error: |fatal: )?(Failed password|Invalid user|(pam_\w+\(sshd:auth\): )?authentication failure|'
               r'Refusing certificate|Connection closed by authenticating user|'
               r'Disconnected from authenticating user|maximum authentication attempts)\b`')

BUILTINS = {
    "ssh_refused": SSH_REFUSED,
    "ssh_accepted": SSH_ACCEPTED,
    "llm_stream": _LLM_STREAM,
    "llm_tag": _LLM_TAG,
}

import chart_packs

PACKS = chart_packs.load(builtins=BUILTINS, windows=tuple(WINDOWS),
                         choice=envnames.env("ATLAS_CHART_PACKS"))
CATALOGUE = PACKS["catalogue"]
