package org.languagetool.rules.spelling.morfologik;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import java.io.IOException;
import java.nio.file.*;
import java.util.Arrays;

/** Test-owned image layer only. Every mutation is restored; no remote/user data. */
public final class DictionaryBoundaryTest {
  public static void main(String[] args) throws Exception {
    String mode = args[0];
    Path index = Path.of("grove-prepared-dictionaries/index.json");
    byte[] originalIndex = Files.readAllBytes(index);
    ObjectMapper json = new ObjectMapper();
    var root = json.readTree(originalIndex);
    ObjectNode entry = (ObjectNode) root.path("dictionaries").get(0);
    String key = entry.path("key").asText(), info = entry.path("info").asText();
    Path file = index.getParent().resolve(entry.path("file").asText());
    byte[] original = Files.readAllBytes(file);
    try {
      switch (mode) {
        case "missing" -> Files.delete(file);
        case "corrupt" -> { byte[] bytes = original.clone(); bytes[bytes.length / 2] ^= 1; Files.write(file, bytes); }
        case "truncated" -> Files.write(file, Arrays.copyOf(original, original.length - 1));
        case "oversized" -> Files.write(file, Arrays.copyOf(original, original.length + 1));
        case "metadata" -> entry.put("metadataSha256", "0".repeat(64));
        case "path" -> entry.put("file", "../unexpected.dict");
        case "engine" -> ((ObjectNode) root).put("engine", "unexpected");
        case "unknown-key" -> key += ":unprepared";
        case "missing-index" -> Files.delete(index);
        case "null-index" -> Files.writeString(index, "null");
        case "trailing-index" -> Files.writeString(index, new String(originalIndex, java.nio.charset.StandardCharsets.UTF_8) + " {}");
        case "large-index" -> Files.write(index, new byte[65537]);
        case "duplicate-index" -> ((com.fasterxml.jackson.databind.node.ArrayNode) root.path("dictionaries")).set(1, entry.deepCopy());
        default -> throw new IllegalArgumentException("Unknown fixture mode");
      }
      if (java.util.Set.of("metadata", "path", "engine", "duplicate-index").contains(mode)) Files.write(index, json.writeValueAsBytes(root));
      boolean rejected = false;
      try { GroveDictionaries.read(key, info); }
      catch (IOException e) { rejected = true; }
      if (!rejected) throw new AssertionError("Invalid prepared data did not fail closed: " + mode);
    } finally {
      Files.write(index, originalIndex);
      Files.write(file, original);
    }
    System.out.println("Prepared dictionary refused " + mode + ".");
  }
}
