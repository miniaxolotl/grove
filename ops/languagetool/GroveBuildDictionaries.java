package org.languagetool.rules.spelling.morfologik;

import java.nio.file.Path;
import java.util.List;
import org.languagetool.GroveSelectedRules;

/** Build-only fixed probes; no request, user dictionary, environment or remote input. */
public final class GroveBuildDictionaries {
  public static void main(String[] args) throws Exception {
    if (args.length != 1) throw new IllegalArgumentException("Expected output directory");
    GroveDictionaries.beginBuild(Path.of(args[0]));
    for (String locale : List.of("en-US", "en-CA", "en-GB", "en-AU", "en-NZ", "en-ZA", "fr-FR", "fr-CA", "fr-BE", "fr-CH", "de-DE", "de-AT", "de-CH"))
      GroveSelectedRules.prepare(locale);
    GroveDictionaries.finishBuild();
  }
}
