// Compiles Main.java and runs it on each case in test/examples/ (NN.in -> NN.out), checking what it prints.
//   java test/RunExamples.java          every case
//   java test/RunExamples.java 3        only case 3
// Output is compared line by line, ignoring spaces at line ends and blank lines at the end. A case that runs longer than
// 20 seconds counts as a fail and is stopped (the owner set 20 s on Nov 30). Each line shows how long the case took.
// Classes go to target/classes (the project's build folder).
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.util.*;
import java.util.concurrent.TimeUnit;
import java.util.stream.*;
import javax.tools.*;

public class RunExamples {
    static String norm(String t) {
        String[] lines = t.replace("\r\n", "\n").split("\n", -1);
        StringBuilder b = new StringBuilder();
        for (int i = 0; i < lines.length; i++) { if (i > 0) b.append('\n'); b.append(lines[i].replaceAll("\\s+$", "")); }
        String s = b.toString();
        while (s.endsWith("\n")) s = s.substring(0, s.length() - 1);
        return s;
    }

    public static void main(String[] args) throws Exception {
        Path root = Paths.get("").toAbsolutePath();
        if (!Files.exists(root.resolve("Main.java"))) { System.out.println("FAIL: there is no Main.java in " + root.getFileName()); System.exit(2); }
        List<String> sources;
        try (Stream<Path> s = Files.list(root)) { sources = s.filter(p -> p.toString().endsWith(".java")).map(Path::toString).sorted().collect(Collectors.toList()); }
        Path classes = root.resolve("target").resolve("classes");
        Files.createDirectories(classes);
        JavaCompiler jc = ToolProvider.getSystemJavaCompiler();
        if (jc == null) { System.out.println("FAIL: this Java has no compiler (it needs a JDK)"); System.exit(2); }
        ByteArrayOutputStream diag = new ByteArrayOutputStream();
        List<String> cargs = new ArrayList<>(List.of("-d", classes.toString(), "-encoding", "UTF-8", "-Xlint:none"));
        cargs.addAll(sources);
        int rc = jc.run(null, diag, diag, cargs.toArray(new String[0]));
        if (rc != 0) {
            System.out.println("FAIL: Main.java did not compile");
            System.out.println(diag.toString(StandardCharsets.UTF_8).replace(root.toString() + File.separator, ""));
            System.exit(2);
        }
        Path dir = root.resolve("test").resolve("examples");
        List<Path> cases;
        try (Stream<Path> s = Files.list(dir)) { cases = s.filter(p -> p.toString().endsWith(".in")).sorted().collect(Collectors.toList()); }
        int only = args.length > 0 && args[args.length - 1].matches("\\d+") ? Integer.parseInt(args[args.length - 1]) : -1;
        String java = ProcessHandle.current().info().command().orElse("java");
        int bad = 0, ran = 0;
        for (Path c : cases) {
            String stem = c.getFileName().toString().replace(".in", "");
            int n = Integer.parseInt(stem);
            if (only >= 0 && n != only) continue;
            ran++;
            String want = Files.readString(dir.resolve(stem + ".out"));
            ProcessBuilder pb = new ProcessBuilder(java, "-Xss256m", "-cp", classes.toString(), "Main").directory(root.toFile());
            pb.environment().remove("JAVA_TOOL_OPTIONS"); pb.environment().remove("_JAVA_OPTIONS"); pb.environment().remove("JDK_JAVA_OPTIONS");
            File errF = File.createTempFile("case", ".err"), outF = File.createTempFile("case", ".out");
            pb.redirectError(errF); pb.redirectOutput(outF); pb.redirectInput(c.toFile());
            long t0 = System.nanoTime();
            Process p = pb.start();
            boolean done = p.waitFor(20, TimeUnit.SECONDS);
            long ms = (System.nanoTime() - t0) / 1_000_000;
            if (!done) {
                p.destroyForcibly(); p.waitFor();
                System.out.println("FAIL case " + n + ": took longer than 20 s (stopped)"); bad++;
            } else {
                String got = Files.readString(outF.toPath()), err = Files.readString(errF.toPath());
                if (p.exitValue() != 0) {
                    String e = err.strip(); if (e.length() > 300) e = e.substring(e.length() - 300);
                    System.out.println("FAIL case " + n + " (" + ms + " ms): it stopped with exit " + p.exitValue() + ": " + e); bad++;
                } else if (!norm(got).equals(norm(want))) {
                    String w = norm(want), g = norm(got);
                    System.out.println("FAIL case " + n + " (" + ms + " ms): expected " + (w.length() > 200 ? w.substring(0, 200) : w) + " | got " + (g.length() > 200 ? g.substring(0, 200) : g)); bad++;
                } else System.out.println("PASS case " + n + " (" + ms + " ms)");
            }
            errF.delete(); outF.delete();
        }
        if (ran == 0) { System.out.println("FAIL: no cases in test/examples"); System.exit(1); }
        System.out.println(bad == 0 ? "all " + ran + " cases pass" : bad + " of " + ran + " cases fail");
        System.exit(bad == 0 ? 0 : 1);
    }
}
