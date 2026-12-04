package org.languagetool;

import java.util.*;
import java.io.IOException;
import org.languagetool.*;
import org.languagetool.rules.Rule;

/** One active pipeline, shared immutable configuration and only a bounded set of
 * reviewed rule objects retained per locale. Never retain complete 13 pipelines.
 * The sole caller is Grove's fixed adapter: no user dictionaries/remote rules. */
public final class GroveSelectedRules {
  private static final Map<String, List<Rule>> selected = new HashMap<>();
  private static final Set<String> locales = Set.of("en-US", "en-CA", "en-GB", "en-AU", "en-NZ", "en-ZA", "fr-FR", "fr-CA", "fr-BE", "fr-CH", "de-DE", "de-AT", "de-CH");
  /** Fixed synthetic preparation only, before admission/readiness. No writer's
   * text may bypass the normal HTTP compute deadline. The caller bounds the
   * entire preparation task and exits the process on timeout. */
  public static void prepare(String locale) throws IOException {
    if (!locales.contains(locale)) throw new IllegalArgumentException("Unsupported Grove locale");
    Language language = Languages.getLanguageForShortCode(locale);
    UserConfig user = new UserConfig();
    JLanguageTool tool = new JLanguageTool(language, List.of(), null, null, null, user, false, false, get(language, null, user));
    String text = locale.startsWith("fr-") ? "L’ordinnateur est prêt. Il sont heureux." : locale.startsWith("de-") ? "Der Computter ist bereit. Das ist ein gute Idee." : "The coluor is wrong.";
    tool.check(text);
  }
  public static synchronized List<Rule> get(Language language, GlobalConfig globalConfig, UserConfig userConfig) {
    // LT represents France with its base French class; the other French
    // variants retain their country code. No unknown caller locale is aliased.
    String nativeCode = language.getShortCodeWithCountryAndVariant();
    String locale = nativeCode.equals("fr") ? "fr-FR" : nativeCode;
    if (!locales.contains(locale)) throw new IllegalArgumentException("Unsupported Grove locale");
    return selected.computeIfAbsent(locale, key -> {
      try {
        Set<String> ids = new HashSet<>();
        if (locale.startsWith("en-")) {
          ids.addAll(List.of("YOUR_YOU_2", "WHO_S_NN_VB", "ITS_TO_IT_S", "IT_IS", "FEWER_LESS", "BETWEEN_YOU_AND_I", "EN_A_VS_AN", "MORFOLOGIK_RULE_" + locale.replace('-', '_').toUpperCase(Locale.ROOT)));
        } else if (locale.startsWith("fr-")) {
          ids.addAll(List.of("FR_SPELLING_RULE", "ILS_ONT"));
        } else {
          ids.addAll(List.of("DE_AGREEMENT", locale.equals("de-CH") ? "SWISS_GERMAN_SPELLER_RULE" : locale.equals("de-AT") ? "AUSTRIAN_GERMAN_SPELLER_RULE" : "GERMAN_SPELLER_RULE"));
        }
        // These are LT's native reviewed implementations, not all of its Java
        // rules followed by a filter. Constructing unused language rules loads
        // large auxiliary dictionaries and defeats bounded cold preparation.
        List<Rule> rules = new ArrayList<>();
        // LT 6.8's four French variants use the same final speller class, data,
        // tokenizer and spelling exceptions. Reuse that native rule instead of
        // compiling identical phrase exceptions four times on a shared CPU.
        // The pipeline and pattern rules still use the requested regional language.
        Rule speller = (locale.startsWith("fr-") ? Languages.getLanguageForShortCode("fr-FR") : language).getDefaultSpellingRule();
        if (speller == null) throw new IllegalStateException("Pinned spelling rule unavailable");
        rules.add(speller);
        if (locale.startsWith("en-")) rules.add(new org.languagetool.rules.en.AvsAnRule(ResourceBundleTools.getMessageBundle(language)));
        else if (locale.startsWith("de-")) rules.add(new org.languagetool.rules.de.AgreementRule(ResourceBundleTools.getMessageBundle(language), (org.languagetool.language.German) language));
        rules.addAll(language.getPatternRules());
        rules.removeIf(rule -> !ids.contains(rule.getId()));
        Set<String> found = new HashSet<>();
        rules.forEach(rule -> found.add(rule.getId()));
        if (!found.equals(ids)) throw new IllegalStateException("Pinned rule set changed");
        return List.copyOf(rules);
      } catch (IOException e) { throw new IllegalStateException("Rule preparation failed"); }
    });
  }
}
