from urllib.parse import urlsplit

from .hyperv_client import JEA_ENDPOINT, Unanswered

DEFAULT_PORT = 5986
TIMEOUT = 60


class SignInRefused(Unanswered):
    pass


def target(url):
    parts = urlsplit(str(url or "").strip())
    if parts.scheme != "https" or not parts.hostname:
        raise ValueError("the address must be https://host:5986, the host's WinRM HTTPS listener")
    if parts.username or parts.password or parts.query or parts.fragment \
            or parts.path not in ("", "/", "/wsman"):
        raise ValueError("the address is the host and port only, like https://host:5986")
    try:
        port = parts.port or DEFAULT_PORT
    except ValueError:
        raise ValueError("the address has a port that is not a number from 1 to 65535") from None
    return parts.hostname, port


def run(url, username, password, command, *, ca_file=None, endpoint=JEA_ENDPOINT,
        timeout=TIMEOUT):
    host, port = target(url)
    if not (username and password):
        raise Unanswered("there is no account to sign in with")
    try:
        import requests
        from pypsrp.exceptions import (AuthenticationError, WinRMError, WinRMTransportError,
                                       WSManFaultError)
        from pypsrp.powershell import PowerShell, RunspacePool
        from pypsrp.wsman import WSMan
    except ImportError:
        raise Unanswered("this Atlas has no WinRM client (the pypsrp package)") from None

    wsman = WSMan(host, port=port, ssl=True, auth="ntlm", username=username, password=password,
                  cert_validation=ca_file or True, encryption="auto",
                  connection_timeout=timeout, read_timeout=timeout,
                  operation_timeout=max(5, timeout - 10), no_proxy=True)
    try:
        with wsman, RunspacePool(wsman, configuration_name=endpoint) as pool:
            ps = PowerShell(pool)
            ps.add_cmdlet(command)
            out = ps.invoke()
            if ps.had_errors and not out:
                first = ps.streams.error[0] if ps.streams.error else ""
                words = " ".join(str(first).split())
                if "CommandNotFound" in str(getattr(first, "fq_error", "")) \
                        or "is not recognized" in words:
                    raise Unanswered(f"the {endpoint} endpoint has no {command} (run "
                                     "relay/hyperv-jea/Install-AtlasHyperVReader.ps1 on the "
                                     "host again)")
                raise Unanswered(f"the host refused {command}")
            return "".join(str(o) for o in out)
    except Unanswered:
        raise
    except AuthenticationError:
        raise SignInRefused("it refused the account: check the name (HOST\\name for a local "
                            "account) and the password") from None
    except WSManFaultError as e:
        if str(e.code) == "5":
            raise Unanswered(f"the {endpoint} endpoint refused this account: it is not the "
                             "account the installer was given (-User)") from None
        raise Unanswered(f"the {endpoint} endpoint did not open (WSMan code {e.code}): is it "
                         "registered? Run relay/hyperv-jea/Install-AtlasHyperVReader.ps1 on "
                         "the host") from None
    except requests.exceptions.SSLError:
        raise Unanswered("its certificate was not trusted, or does not name this address "
                         "(ATLAS_WINDOWS_CA_FILE is the certificate that signed it)") from None
    except requests.exceptions.Timeout:
        raise Unanswered(f"it did not answer on port {port} in time") from None
    except requests.exceptions.ConnectionError:
        raise Unanswered(f"nothing answered on port {port} (is the HTTPS listener on, and the "
                         "firewall open to this Atlas?)") from None
    except WinRMTransportError as e:
        raise Unanswered(f"WinRM answered HTTP {getattr(e, 'code', '?')}") from None
    except WinRMError as e:
        raise Unanswered(f"WinRM refused the session ({type(e).__name__})") from None
