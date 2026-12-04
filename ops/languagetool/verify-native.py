"""Synthetic native-speller probe; run only against a disposable checker."""

import json
import sys
import time
from urllib.error import HTTPError
from urllib.parse import urlencode
from urllib.request import urlopen


origin = sys.argv[1] if len(sys.argv) > 1 else 'http://languagetool:8081'
rule = 'SWISS_GERMAN_SPELLER_RULE'


def check(text):
    data = urlencode(dict(language='de-CH', enabledOnly='true',
                          enabledRules=rule, text=text)).encode()
    with urlopen(origin + '/v2/check', data=data, timeout=15) as response:
        result = json.load(response)
    assert result['software']['version'] == '6.8'
    assert result['language']['code'] == 'de-CH'
    assert not result.get('warnings', {}).get('incompleteResults')
    return result['matches']


# First-use setup is recorded separately from warm interactive timing. Normal
# server deadlines, container memory and noexec restrictions remain unchanged.
start = time.monotonic()
# Only this fixed synthetic setup input may be repeated, as in GroveServer's
# cold startup probe. Report retries honestly; this is not first-request/API
# latency acceptance and never authorizes retrying a writer's paragraph.
for attempt in range(1, 4):
    try:
        matches = check('Das ist ein Fehller.')
        break
    except HTTPError as error:
        if error.code not in (500, 503) or attempt == 3:
            raise
assert any(match['rule']['id'] == rule and
           any(r['value'] == 'Fehler' for r in match['replacements'])
           for match in matches), 'Known Swiss spelling correction missing'
setup_seconds = time.monotonic() - start

start = time.monotonic()
assert check('Die Strasse ist breit. Der Fussball ist rund.') == []
matches = check('Die Straße ist breit.')
assert any(any(r['value'] == 'Strasse' for r in match['replacements'])
           for match in matches), 'Swiss orthography was not selected'
print(json.dumps(dict(native_swiss_speller='passed',
                      setup_attempts=attempt,
                      setup_seconds=round(setup_seconds, 3),
                      warm_checks_seconds=round(time.monotonic() - start, 3))))
