package org.languagetool;

/** Test-only native-preparation seam. Real grammar rules are covered by the
 * cold image, mixed-locale and restart fixtures, not copied into this stub. */
public final class GroveSelectedRules {
  public static void prepare(String locale) throws java.io.IOException {
    String mode = System.getProperty("fixture.mode");
    if (mode.equals("native-failed")) throw new java.io.IOException("Synthetic preparation failure");
    if (mode.equals("native-held") && locale.equals("en-US")) {
      var gate = java.nio.file.Path.of(System.getProperty("fixture.count") + ".release");
      long deadline = System.nanoTime() + java.util.concurrent.TimeUnit.SECONDS.toNanos(5);
      while (!java.nio.file.Files.exists(gate)) {
        if (System.nanoTime() > deadline) throw new java.io.IOException("Synthetic preparation gate expired");
        try { Thread.sleep(10); }
        catch (InterruptedException e) { Thread.currentThread().interrupt(); throw new java.io.IOException(e); }
      }
    }
  }
}
