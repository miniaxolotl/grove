"""Synthetic regional spelling/grammar and mixed-profile deadline regression."""
import json
import math
import sys
import time
from urllib.parse import urlencode
from urllib.request import urlopen

origin = sys.argv[1] if len(sys.argv) > 1 else 'http://languagetool:8081'
locales = ('en-US', 'en-CA', 'en-GB', 'en-AU', 'en-NZ', 'en-ZA',
           'fr-FR', 'fr-CA', 'fr-BE', 'fr-CH', 'de-DE', 'de-AT', 'de-CH')
timings = []

for repetition in range(3):
    for profile in ('both', 'spelling', 'grammar'):
        for locale in locales:
            family = locale[:2]
            spelling = ('FR_SPELLING_RULE' if family == 'fr' else
                        {'de-DE': 'GERMAN_SPELLER_RULE',
                         'de-AT': 'AUSTRIAN_GERMAN_SPELLER_RULE',
                         'de-CH': 'SWISS_GERMAN_SPELLER_RULE'}.get(
                             locale, 'MORFOLOGIK_RULE_' + locale.replace('-', '_').upper()))
            grammar = 'ILS_ONT' if family == 'fr' else 'DE_AGREEMENT' if family == 'de' else 'BETWEEN_YOU_AND_I'
            text = ('L’ordinnateur est prêt. Il sont heureux.' if family == 'fr' else
                    'Der Computter ist bereit. Das ist ein gute Idee.' if family == 'de' else
                    'The coluor is wrong. Keep this between you and I.')
            expected = 'ordinateur' if family == 'fr' else 'Computer' if family == 'de' else 'color' if locale == 'en-US' else 'colour'
            rules = [spelling, grammar] if profile == 'both' else [spelling] if profile == 'spelling' else [grammar]
            # Unique fixed synthetic text exercises privacy without a payload log.
            text += ' GroveSyntheticMarker.'
            data = urlencode(dict(language=locale, enabledOnly='true',
                                  enabledRules=','.join(rules), level='default', text=text)).encode()
            started = time.monotonic()
            with urlopen(origin + '/v2/check', data=data, timeout=2.5) as response:
                result = json.load(response)
            timings.append((time.monotonic() - started) * 1000)
            assert result['software']['version'] == '6.8'
            assert not result.get('warnings', {}).get('incompleteResults')
            matches = result['matches']
            assert all(m['rule']['id'] in rules for m in matches), 'Unselected rule returned'
            if profile != 'grammar':
                assert any(m['rule']['id'] == spelling and expected in
                           [r['value'] for r in m['replacements']] for m in matches), 'Regional spelling correction missing'
            if profile != 'spelling':
                assert any(m['rule']['id'] == grammar for m in matches), 'Regional grammar correction missing'

ordered = sorted(timings)
print(json.dumps(dict(regional_checks=len(timings), locales=len(locales),
                      profiles=3, deadline_ms=2500,
                      p95_ms=round(ordered[math.ceil(len(ordered) * .95) - 1], 1),
                      max_ms=round(max(ordered), 1))))
