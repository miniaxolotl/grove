package org.languagetool;

import java.util.List;
import org.languagetool.rules.Rule;

/** Real pinned LT rules, not the launcher fixture's preparation stub. */
public final class SelectedRulesTest {
  private static JLanguageTool tool(Language language, List<Rule> rules) {
    return new JLanguageTool(language, List.of(), null, null, null, new UserConfig(), false, false, rules);
  }

  private static List<String> matches(JLanguageTool tool, String text) throws Exception {
    return tool.check(text).stream().map(match -> match.getRule().getId() + ":" + match.getFromPos() + ":" + match.getToPos() + ":" + match.getSuggestedReplacements()).toList();
  }

  public static void main(String[] args) throws Exception {
    Rule shared = null;
    for (String locale : List.of("fr-FR", "fr-CA", "fr-BE", "fr-CH")) {
      Language language = Languages.getLanguageForShortCode(locale);
      var selected = GroveSelectedRules.get(language, null, new UserConfig());
      var spelling = selected.stream().filter(rule -> rule.getId().equals("FR_SPELLING_RULE")).toList();
      if (spelling.size() != 1 || selected.stream().noneMatch(rule -> rule.getId().equals("ILS_ONT"))) throw new AssertionError("French reviewed rules changed");
      if (shared == null) shared = spelling.get(0);
      else if (spelling.get(0) != shared) throw new AssertionError("French regions rebuilt the identical native speller");
      JLanguageTool optimized = tool(language, spelling);
      JLanguageTool nativeTool = tool(language, List.of(language.getDefaultSpellingRule()));
      for (String text : List.of(
          "L’ordinnateur est prêt. Il sont heureux.",
          "Le courriel est prêt. Québec est une ville.",
          "Septante et nonante sont des nombres.",
          "Huitante est un nombre.",
          "Après-midi, les enfants mangent des pommes.",
          "📌 L’éléphannt est ici. Excalidraw et Canva.")) {
        if (!matches(optimized, text).equals(matches(nativeTool, text))) throw new AssertionError("Native regional spelling changed for " + locale);
      }
      if (!language.getShortCodeWithCountryAndVariant().equals(locale.equals("fr-FR") ? "fr" : locale)) throw new AssertionError("Regional pipeline language was aliased");
    }
    System.out.println("Shared French speller matches all four native regional controls; pipeline locales remain distinct.");
  }
}
