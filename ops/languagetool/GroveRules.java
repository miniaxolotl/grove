import java.nio.file.*;
import java.util.*;
import javax.xml.parsers.DocumentBuilderFactory;
import javax.xml.transform.*;
import javax.xml.transform.dom.DOMSource;
import javax.xml.transform.stream.StreamResult;
import org.w3c.dom.*;

/** Build-time projection of pinned upstream XML onto Grove's reviewed rule set.
 * Preserve support definitions, notices and complete selected groups. Originals
 * remain in the image, outside LT's active resource paths, for source inspection. */
public final class GroveRules {
  public static void main(String[] args) throws Exception {
    Path root = Path.of(args[0]);
    Set<String> keep = Set.of("YOUR_YOU_2", "WHO_S_NN_VB", "ITS_TO_IT_S", "IT_IS", "FEWER_LESS", "BETWEEN_YOU_AND_I", "ILS_ONT");
    Set<String> found = new HashSet<>();
    var factory = DocumentBuilderFactory.newInstance();
    factory.setFeature("http://xml.org/sax/features/external-general-entities", false);
    factory.setFeature("http://xml.org/sax/features/external-parameter-entities", false);
    factory.setFeature("http://apache.org/xml/features/nonvalidating/load-external-dtd", false);
    for (String language : List.of("en", "fr", "de")) {
      try (var files = Files.walk(root.resolve("org/languagetool/rules/" + language))) {
        for (Path file : files.filter(p -> p.getFileName().toString().equals("grammar.xml")).toList()) {
          Path original = root.resolve("grove-upstream-rules").resolve(root.relativize(file));
          Files.createDirectories(original.getParent());
          Files.copy(file, original, StandardCopyOption.REPLACE_EXISTING);
          var doc = factory.newDocumentBuilder().parse(file.toFile());
          var categories = doc.getElementsByTagName("category");
          for (int i = categories.getLength() - 1; i >= 0; i--) {
            Element category = (Element) categories.item(i);
            for (int j = category.getChildNodes().getLength() - 1; j >= 0; j--) {
              Node child = category.getChildNodes().item(j);
              if (child instanceof Element rule && Set.of("rule", "rulegroup").contains(rule.getTagName())) {
                if (keep.contains(rule.getAttribute("id"))) found.add(rule.getAttribute("id"));
                else category.removeChild(rule);
              }
            }
            if (category.getElementsByTagName("rule").getLength() == 0) category.getParentNode().removeChild(category);
          }
          var transformer = TransformerFactory.newInstance().newTransformer();
          transformer.setOutputProperty(OutputKeys.ENCODING, "UTF-8");
          transformer.transform(new DOMSource(doc), new StreamResult(file.toFile()));
        }
      }
    }
    if (!found.equals(keep)) throw new IllegalStateException("Pinned grammar rules changed");
    if (args.length > 1) {
      Path pipeline = Path.of(args[1]);
      String source = Files.readString(pipeline);
      Path retained = root.resolve("grove-runtime-source");
      Files.createDirectories(retained);
      Files.writeString(retained.resolve("Pipeline.upstream.java"), source);
      String shortCall = "super(language, altLanguages, motherTongue, cache, globalConfig, userConfig, inputLogging);";
      String longCall = "super(language, altLanguages, motherTongue, cache, globalConfig, userConfig, inputLogging, withLanguageModel);";
      if (!source.contains(shortCall) || !source.contains(longCall)) throw new IllegalStateException("Pinned pipeline constructor changed");
      source = source.replace(shortCall, "super(language, altLanguages, motherTongue, cache, globalConfig, userConfig, inputLogging, false, GroveSelectedRules.get(language, globalConfig, userConfig));")
        .replace(longCall, "super(language, altLanguages, motherTongue, cache, globalConfig, userConfig, inputLogging, withLanguageModel, GroveSelectedRules.get(language, globalConfig, userConfig));");
      Files.writeString(pipeline, source);
      Files.writeString(retained.resolve("Pipeline.java"), source);
    }
    if (args.length > 2) {
      Path speller = Path.of(args[2]);
      String source = Files.readString(speller);
      Path retained = root.resolve("grove-runtime-source");
      Files.createDirectories(retained);
      Files.writeString(retained.resolve("MorfologikMultiSpeller.upstream.java"), source);
      String cache = "    Dictionary dictFromCache = dicPathToDict.get(cacheKey);";
      String serialized = "      ByteArrayInputStream fsaInStream = new ByteArrayInputStream(fsaOutStream.toByteArray());";
      if (source.indexOf(cache) < 0 || source.indexOf(cache) != source.lastIndexOf(cache) ||
          source.indexOf(serialized) < 0 || source.indexOf(serialized) != source.lastIndexOf(serialized))
        throw new IllegalStateException("Pinned dictionary construction changed");
      source = source.replace(cache,
          "    if (!isUserDict && !dicPathToDict.containsKey(cacheKey)) {\n" +
          "      Dictionary prepared = GroveDictionaries.read(cacheKey, infoPath);\n" +
          "      if (prepared != null) dicPathToDict.put(cacheKey, prepared);\n" +
          "    }\n" + cache).replace(serialized,
          "      if (!isUserDict) GroveDictionaries.prepare(cacheKey, infoPath, fsaOutStream.toByteArray());\n" + serialized);
      Files.writeString(speller, source);
      Files.writeString(retained.resolve("MorfologikMultiSpeller.java"), source);
    }
  }
}
