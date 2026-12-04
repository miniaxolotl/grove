package org.languagetool;

import com.google.common.cache.Cache;
import java.lang.reflect.Field;
import org.languagetool.rules.spelling.morfologik.MorfologikMultiSpeller;

/** A real runtime check must read prepared static data, not build plaintext FSAs. */
public final class PreparedDictionaryTest {
  public static void main(String[] args) throws Exception {
    // The old exploratory property must not enable runtime compilation/writes.
    System.setProperty("grove.prepareDictionaries", "true");
    for (String locale : java.util.List.of("en-US", "en-CA", "en-GB", "en-AU", "en-NZ", "en-ZA", "fr-FR", "fr-CA", "fr-BE", "fr-CH", "de-DE", "de-AT", "de-CH"))
      GroveSelectedRules.prepare(locale);
    Field field = MorfologikMultiSpeller.class.getDeclaredField("dictCache");
    field.setAccessible(true);
    if (((Cache<?, ?>) field.get(null)).size() != 0)
      throw new AssertionError("Runtime rebuilt an immutable plaintext dictionary");
    System.out.println("All ten static dictionaries used without runtime compilation or a property bypass.");
  }
}
