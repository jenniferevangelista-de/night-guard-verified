"""Submits the official TESTNET identity verifier form with its own prefilled sample data (John Doe),
then hands the result to the local callback of agent-account.js. Test identities only."""
import re, sys, urllib.parse, urllib.request

verifier_url = sys.argv[1]
html = urllib.request.urlopen(verifier_url, timeout=30).read().decode()
fields = {}
for tag in re.findall(r"<input[^>]*>", html):
    name = re.search(r'name="([^"]*)"', tag); value = re.search(r'value="([^"]*)"', tag)
    if not name or 'type="submit"' in tag or 'type="checkbox"' in tag:
        continue
    fields[name.group(1)] = value.group(1) if value else ""
fields["expiry"] = "2027-11"

class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *a, **k): return None
opener = urllib.request.build_opener(NoRedirect)
req = urllib.request.Request(urllib.parse.urljoin(verifier_url, "/api/submit"), data=urllib.parse.urlencode(fields).encode())
try:
    res = opener.open(req, timeout=60); location = res.headers.get("Location"); body = res.read().decode()[:300]
except urllib.error.HTTPError as e:
    location = e.headers.get("Location"); body = ""
if not location:
    sys.exit("verifier did not redirect: " + body)
# Follow provider redirects until the one that points at the local callback.
for _ in range(5):
    if location.startswith("http://127.0.0.1"):
        break
    try:
        res = opener.open(location, timeout=60); location = res.headers.get("Location") or sys.exit("no redirect to the callback")
    except urllib.error.HTTPError as e:
        location = e.headers.get("Location") or sys.exit("no redirect to the callback")
base, _, fragment = location.partition("#")
done = base.replace("/callback", "/done") + "?" + fragment
print("callback reached:", urllib.request.urlopen(done, timeout=30).read().decode())
