package org.languagetool.server;

import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpHandler;
import com.sun.net.httpserver.HttpServer;
import java.io.IOException;
import java.io.UncheckedIOException;
import java.net.HttpURLConnection;
import java.net.InetSocketAddress;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.concurrent.ThreadPoolExecutor;
import java.util.concurrent.TimeUnit;

/** Runs the production launcher against a deterministic upstream-engine fixture.
 * Real JDK HTTP transport, readiness handler and admission executor are retained.
 * Only the upstream grammar engine is replaced, so cold failure is deterministic
 * without relying on machine speed or sending any user text. */
public final class StartupTest {
  public static void main(String[] args) throws Exception {
    coldCheckCanRecover();
    failedChecksNeverBecomeReady();
    regionalFailureNeverBecomesReady();
    nativeFailureNeverBecomesReady();
    readinessWaitsForNativePreparation();
    System.out.println("Startup recovery and fail-closed readiness passed.");
  }

  private static Process start(String mode, Path count) throws IOException {
    return new ProcessBuilder(
        Path.of(System.getProperty("java.home"), "bin", "java").toString(),
        "-Dfixture.mode=" + mode, "-Dfixture.count=" + count,
        "-cp", System.getProperty("java.class.path"), GroveServer.class.getName())
        .redirectOutput(ProcessBuilder.Redirect.DISCARD)
        .redirectError(ProcessBuilder.Redirect.DISCARD)
        .start();
  }

  private static boolean ready() {
    try {
      HttpURLConnection connection = (HttpURLConnection) URI.create("http://127.0.0.1:8081/ready").toURL().openConnection();
      connection.setConnectTimeout(200);
      connection.setReadTimeout(200);
      try { return connection.getResponseCode() == 200; }
      finally { connection.disconnect(); }
    } catch (IOException e) { return false; }
  }

  private static void stop(Process child) throws InterruptedException {
    child.destroy();
    if (!child.waitFor(3, TimeUnit.SECONDS)) {
      child.destroyForcibly();
      if (!child.waitFor(3, TimeUnit.SECONDS)) throw new AssertionError("Fixture child did not stop");
    }
  }

  private static void coldCheckCanRecover() throws Exception {
    Path count = Files.createTempFile("lt-cold-start-", ".count");
    Process child = start("cold", count);
    try {
      long deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(10);
      boolean healthy = false;
      while (child.isAlive() && System.nanoTime() < deadline) {
        if (ready()) { healthy = true; break; }
        Thread.sleep(25);
      }
      if (!healthy) throw new AssertionError("Cold startup exited after a transient first-check failure instead of retrying");
      if (!Files.readString(count).equals("15")) throw new AssertionError("Readiness must follow recovery and all thirteen regional spelling probes");
    } finally { stop(child); Files.deleteIfExists(count); }
  }

  private static void failedChecksNeverBecomeReady() throws Exception {
    Path count = Files.createTempFile("lt-failed-start-", ".count");
    Process child = start("failed", count);
    try {
      long deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(10);
      while (child.isAlive() && System.nanoTime() < deadline) {
        if (ready()) throw new AssertionError("A failed startup check became ready");
        Thread.sleep(25);
      }
      if (child.isAlive()) throw new AssertionError("Startup retries were not bounded");
      if (child.exitValue() == 0) throw new AssertionError("Permanent startup failure did not fail closed");
      int requests = Integer.parseInt(Files.readString(count));
      if (requests < 1 || requests > 3) throw new AssertionError("Unexpected startup attempt bound");
    } finally { stop(child); Files.deleteIfExists(count); }
  }

  private static void regionalFailureNeverBecomesReady() throws Exception {
    Path count = Files.createTempFile("lt-regional-start-", ".count");
    Process child = start("regional-failed", count);
    try {
      long deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(10);
      while (child.isAlive() && System.nanoTime() < deadline) {
        if (ready()) throw new AssertionError("A failed regional probe became ready");
        Thread.sleep(25);
      }
      if (child.isAlive() || child.exitValue() == 0) throw new AssertionError("Regional failure did not stop startup");
      if (!Files.readString(count).equals("16")) throw new AssertionError("The final regional probe must be bounded to three attempts");
    } finally { stop(child); Files.deleteIfExists(count); }
  }

  private static void nativeFailureNeverBecomesReady() throws Exception {
    Path count = Files.createTempFile("lt-native-failure-", ".count");
    Process child = start("native-failed", count);
    try {
      long deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(10);
      while (child.isAlive() && System.nanoTime() < deadline) {
        if (ready()) throw new AssertionError("Failed native preparation became ready");
        Thread.sleep(25);
      }
      if (child.isAlive() || child.exitValue() == 0) throw new AssertionError("Native preparation failure did not stop startup");
      if (!Files.readString(count).equals("1")) throw new AssertionError("Regional HTTP checks ran after failed native preparation");
    } finally { stop(child); Files.deleteIfExists(count); }
  }

  private static void readinessWaitsForNativePreparation() throws Exception {
    Path count = Files.createTempFile("lt-native-held-", ".count");
    Path gate = Path.of(count + ".release");
    Process child = start("native-held", count);
    try {
      long deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(10);
      while (child.isAlive() && !Files.readString(count).equals("1") && System.nanoTime() < deadline) Thread.sleep(25);
      if (!child.isAlive() || !Files.readString(count).equals("1")) throw new AssertionError("Initial HTTP probe did not finish");
      if (ready()) throw new AssertionError("Readiness did not wait for native preparation");
      Files.writeString(gate, "release");
      boolean healthy = false;
      while (child.isAlive() && System.nanoTime() < deadline) {
        if (ready()) { healthy = true; break; }
        Thread.sleep(25);
      }
      if (!healthy || !Files.readString(count).equals("14")) throw new AssertionError("Readiness must follow preparation and all regional HTTP checks");
    } finally { stop(child); Files.deleteIfExists(count); Files.deleteIfExists(gate); }
  }
}

// Minimal upstream fixture types. These compile only into the disposable test
// directory; they are never copied into the checker image or runtime classpath.
final class HTTPServerConfig {
  HTTPServerConfig(String[] args) {}
}

final class DatabaseAccess {
  static void init(HTTPServerConfig config) {}
}

class HTTPServer {
  protected final HttpServer server;
  protected final HttpHandler httpHandler;
  private int checks;

  HTTPServer(HTTPServerConfig config, boolean ignored, Object first, Object second) {
    try {
      server = HttpServer.create(new InetSocketAddress("127.0.0.1", 8081), 0);
      httpHandler = this::check;
      server.createContext("/", httpHandler);
      server.setExecutor(getExecutorService(config));
    } catch (IOException e) { throw new UncheckedIOException(e); }
  }

  protected ThreadPoolExecutor getExecutorService(HTTPServerConfig config) {
    throw new AssertionError("The production admission executor must be used");
  }

  public void run() { server.start(); }

  private void check(HttpExchange exchange) throws IOException {
    String input = new String(exchange.getRequestBody().readAllBytes(), StandardCharsets.UTF_8);
    java.util.Map<String, String> form = new java.util.HashMap<>();
    for (String pair : input.split("&")) {
      String[] parts = pair.split("=", 2);
      if (parts.length == 2) form.put(parts[0], java.net.URLDecoder.decode(parts[1], StandardCharsets.UTF_8));
    }
    checks++;
    Files.writeString(Path.of(System.getProperty("fixture.count")), String.valueOf(checks));
    String mode = System.getProperty("fixture.mode");
    String locale = form.get("language");
    boolean success = mode.equals("cold") ? checks > 1 : !mode.equals("failed") && !(mode.equals("regional-failed") && "de-CH".equals(locale));
    String rule = form.get("enabledRules").split(",")[0];
    String replacement = rule.equals("EN_A_VS_AN") ? "an" : locale.startsWith("fr-") ? "ordinateur" : locale.startsWith("de-") ? "Computer" : locale.equals("en-US") ? "color" : "colour";
    byte[] body = (success
        ? "{\"software\":{\"version\":\"6.8\"},\"matches\":[{\"rule\":{\"id\":\"" + rule + "\"},\"replacements\":[{\"value\":\"" + replacement + "\"}]}]}"
        : "{\"error\":\"synthetic cold-check timeout\"}").getBytes(StandardCharsets.UTF_8);
    exchange.getResponseHeaders().set("Content-Type", "application/json");
    exchange.sendResponseHeaders(success ? 200 : 503, body.length);
    exchange.getResponseBody().write(body);
    exchange.close();
  }
}
