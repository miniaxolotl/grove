package org.languagetool;

import com.fasterxml.jackson.databind.ObjectMapper;
import java.util.*;

/** Fixed synthetic probes, run in independent stock-core/prepared-core JVMs. */
public final class DictionaryComparison {
  public static void main(String[] args) throws Exception {
    ObjectMapper json = new ObjectMapper();
    for (String locale : List.of("en-US", "en-CA", "en-GB", "en-AU", "en-NZ", "en-ZA", "fr-FR", "fr-CA", "fr-BE", "fr-CH", "de-DE", "de-AT", "de-CH")) {
      Language language = Languages.getLanguageForShortCode(locale);
      UserConfig user = new UserConfig();
      JLanguageTool tool = new JLanguageTool(language, List.of(), null, null, null, user, false, false, GroveSelectedRules.get(language, null, user));
      List<String> texts = locale.startsWith("de-") ? List.of(
          "Der Computter ist bereit. Das ist ein gute Idee.",
          "Die Straße ist lang. Die Strasse ist lang.",
          "Das Krankenhaus und die Krankenhäuser sind offen.",
          "Der Jänner ist kalt. Der Januar ist kalt.",
          "Wir essen Marillen und Aprikosen mit Schlagobers.",
          "Der Fussgänger geht über die Fußgängerbrücke.",
          "Die Donaudampfschifffahrtsgesellschaft arbeitet.",
          "Die Donaudampfschifffahrtsgesellschafft arbeitet.",
          "📌 Die Äpfell sind süß und die Häuser groß.",
          "GitHub und PostgreSQL sind hier. Das ist ein gute Idee.") :
        locale.startsWith("fr-") ? List.of(
          "L’ordinnateur est prêt. Il sont heureux.",
          "Le courriel est prêt. Québec est une ville.",
          "Septante et nonante sont des nombres.",
          "Huitante est un nombre.",
          "Après-midi, les enfants mangent des pommes.",
          "📌 L’éléphannt est ici. Excalidraw et Canva.") : List.of(
          "The coluor is wrong. Keep this between you and I.",
          "The color and colour are different.",
          "The organisation and organization are here.",
          "The aluminium and aluminum are here.",
          "We traveled and travelled to the theater and theatre.",
          "This is a hour away. GitHub and PostgreSQL are here.",
          "The neighbours organize a defence against the center.",
          "📌 The computter has a keyboard.");
      int cases = 0;
      for (String text : texts) {
        var matches = tool.check(text);
        if (cases == 0) {
          String expected = locale.startsWith("de-") ? "Computer" : locale.startsWith("fr-") ? "ordinateur" : locale.equals("en-US") ? "color" : "colour";
          if (matches.stream().noneMatch(match -> match.getSuggestedReplacements().contains(expected)))
            throw new AssertionError("Positive regional spelling control missing");
        }
        var normalized = matches.stream().map(match -> List.of(
            match.getRule().getId(), match.getFromPos(), match.getToPos(), match.getSuggestedReplacements())).toList();
        System.out.println(json.writeValueAsString(List.of(locale, cases++, normalized)));
      }
    }
  }
}
