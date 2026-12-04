package org.languagetool.rules.spelling.morfologik;

import com.fasterxml.jackson.databind.ObjectMapper;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.security.MessageDigest;
import java.util.*;
import morfologik.stemming.Dictionary;
import static org.languagetool.JLanguageTool.getDataBroker;

/** Build/read LT's own immutable plaintext FSAs. Never used for user dictionaries. */
public final class GroveDictionaries {
  private static final Path ROOT = Path.of("grove-prepared-dictionaries");
  private static final int MAX_FILE = 8 * 1024 * 1024;
  private static final Set<String> INFO = Set.of(
      "/en/hunspell/en_US.info", "/en/hunspell/en_CA.info", "/en/hunspell/en_GB.info",
      "/en/hunspell/en_AU.info", "/en/hunspell/en_NZ.info", "/en/hunspell/en_ZA.info",
      "/fr/french.info", "/de/hunspell/de_DE.info", "/de/hunspell/de_AT.info", "/de/hunspell/de_CH.info");
  public record Entry(String key, String info, String file, int bytes, String sha256, String metadataSha256) {}
  public record Index(int version, String engine, List<Entry> dictionaries) {}
  private static final Map<String, Entry> built = new TreeMap<>();
  private static Path buildRoot;
  private static Map<String, Entry> loaded;

  private static IOException unavailable() { return new IOException("Prepared dictionary unavailable"); }
  private static String hash(byte[] bytes) throws IOException {
    try { return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes)); }
    catch (java.security.NoSuchAlgorithmException e) { throw unavailable(); }
  }
  private static String file(String key) throws IOException {
    return hash(key.getBytes(StandardCharsets.UTF_8)) + ".dict";
  }
  private static byte[] bounded(InputStream input, int limit) throws IOException {
    byte[] bytes = input.readNBytes(limit + 1);
    if (bytes.length > limit) throw unavailable();
    return bytes;
  }
  private static byte[] metadata(String info) throws IOException {
    try (var input = getDataBroker().getFromResourceDirAsStream(info)) {
      return bounded(input, 65536);
    }
  }
  private static synchronized Map<String, Entry> index() throws IOException {
    if (loaded != null) return loaded;
    Index index;
    try (var input = Files.newInputStream(ROOT.resolve("index.json"))) {
      index = new ObjectMapper().enable(com.fasterxml.jackson.databind.DeserializationFeature.FAIL_ON_TRAILING_TOKENS)
          .readValue(bounded(input, 65536), Index.class);
    }
    if (index == null || index.version() != 1 || !"6.8".equals(index.engine()) ||
        index.dictionaries() == null || index.dictionaries().size() != INFO.size()) throw unavailable();
    Map<String, Entry> entries = new HashMap<>();
    Set<String> info = new HashSet<>();
    for (Entry entry : index.dictionaries()) {
      if (entry == null || entry.key() == null || entry.info() == null || !INFO.contains(entry.info()) ||
          !file(entry.key()).equals(entry.file()) || entry.bytes() <= 0 || entry.bytes() > MAX_FILE ||
          entry.sha256() == null || !entry.sha256().matches("[a-f0-9]{64}") ||
          entry.metadataSha256() == null || !entry.metadataSha256().matches("[a-f0-9]{64}") ||
          entries.put(entry.key(), entry) != null || !info.add(entry.info())) throw unavailable();
    }
    if (!info.equals(INFO)) throw unavailable();
    loaded = Map.copyOf(entries);
    return loaded;
  }
  static Dictionary read(String key, String info) throws IOException {
    if (!INFO.contains(info) || buildRoot != null) return null;
    Entry entry = index().get(key);
    if (entry == null || !entry.info().equals(info)) throw unavailable();
    byte[] bytes;
    try (var input = Files.newInputStream(ROOT.resolve(entry.file()))) {
      bytes = bounded(input, entry.bytes());
    }
    byte[] metadata = metadata(info);
    if (bytes.length != entry.bytes() || !hash(bytes).equals(entry.sha256()) ||
        !hash(metadata).equals(entry.metadataSha256())) throw unavailable();
    return Dictionary.read(new ByteArrayInputStream(bytes), new ByteArrayInputStream(metadata));
  }

  // Only the build entry point calls these methods. No environment/property
  // switch can turn runtime checks into a writer or a compilation fallback.
  static void beginBuild(Path directory) throws IOException {
    if (buildRoot != null || loaded != null) throw unavailable();
    Files.createDirectories(directory);
    buildRoot = directory;
  }
  static void prepare(String key, String info, byte[] bytes) throws IOException {
    if (buildRoot == null || !INFO.contains(info)) return;
    if (bytes.length == 0 || bytes.length > MAX_FILE) throw unavailable();
    Entry entry = new Entry(key, info, file(key), bytes.length, hash(bytes), hash(metadata(info)));
    Entry previous = built.putIfAbsent(key, entry);
    if (previous != null && !previous.equals(entry)) throw unavailable();
    Files.write(buildRoot.resolve(entry.file()), bytes);
  }
  static void finishBuild() throws IOException {
    if (buildRoot == null || built.size() != INFO.size() ||
        !built.values().stream().map(Entry::info).collect(java.util.stream.Collectors.toSet()).equals(INFO))
      throw unavailable();
    Files.write(buildRoot.resolve("index.json"), new ObjectMapper().writeValueAsBytes(
        new Index(1, "6.8", List.copyOf(built.values()))));
  }
}
