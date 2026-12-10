package io.github.cjsan30.shinhanhae.calculator;

import android.util.Base64;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.OutputStream;

@CapacitorPlugin(name = "EvidenceVault")
public class EvidenceVaultPlugin extends Plugin {
    private File vault() {
        File directory = new File(getContext().getFilesDir(), "evidence");
        if (!directory.exists() && !directory.mkdirs()) throw new IllegalStateException("증빙 보관함을 만들지 못했습니다.");
        return directory;
    }

    /** True when the file is gone afterwards; a file that was already missing counts as removed. */
    static boolean removeFile(File file) {
        return !file.exists() || file.delete() || !file.exists();
    }

    interface Content { void writeTo(OutputStream output) throws IOException; }

    /**
     * Writes to a temporary file and moves it into place only once complete. A write that fails partway
     * (storage full) leaves neither a partial evidence file nor the temporary one (error catalog E23).
     */
    static void writeWhole(File target, Content content) throws IOException {
        File partial = new File(target.getParentFile(), target.getName() + ".part");
        try {
            try (FileOutputStream output = new FileOutputStream(partial)) { content.writeTo(output); output.getFD().sync(); }
            if (target.exists() && !target.delete()) throw new IOException("Could not replace " + target.getName());
            if (!partial.renameTo(target)) throw new IOException("Could not move " + partial.getName());
        } catch (IOException | RuntimeException error) {
            partial.delete();
            throw error;
        }
    }

    private String safeId(String id) {
        if (id == null || !id.matches("[A-Za-z0-9_-]{8,80}")) throw new IllegalArgumentException("증빙 식별자가 올바르지 않습니다.");
        return id;
    }

    @com.getcapacitor.PluginMethod
    public void save(PluginCall call) {
        try {
            String id = safeId(call.getString("id"));
            String data = call.getString("base64Data");
            if (data == null) throw new IllegalArgumentException("증빙 데이터가 필요합니다.");
            byte[] bytes = Base64.decode(data, Base64.DEFAULT);
            writeWhole(new File(vault(), id), output -> output.write(bytes));
            JSObject result = new JSObject(); result.put("id", id); result.put("size", bytes.length); call.resolve(result);
        } catch (Exception error) { call.reject("증빙 파일을 보관하지 못했습니다.", error); }
    }

    @com.getcapacitor.PluginMethod
    public void read(PluginCall call) {
        try {
            String id = safeId(call.getString("id"));
            File file = new File(vault(), id);
            if (!file.exists()) { call.reject("보관된 증빙 파일을 찾지 못했습니다.", "EVIDENCE_NOT_FOUND"); return; }
            byte[] bytes = new byte[(int) file.length()];
            try (FileInputStream input = new FileInputStream(file)) {
                int offset = 0; while (offset < bytes.length) { int read = input.read(bytes, offset, bytes.length - offset); if (read < 0) break; offset += read; }
            }
            JSObject result = new JSObject(); result.put("base64Data", Base64.encodeToString(bytes, Base64.NO_WRAP)); result.put("size", bytes.length); call.resolve(result);
        } catch (Exception error) { call.reject("증빙 파일을 읽지 못했습니다.", error); }
    }

    @com.getcapacitor.PluginMethod
    public void remove(PluginCall call) {
        try {
            String id = safeId(call.getString("id"));
            if (!removeFile(new File(vault(), id))) { call.reject("증빙 파일을 삭제하지 못했습니다.", "EVIDENCE_REMOVE_FAILED"); return; }
            call.resolve();
        }
        catch (Exception error) { call.reject("증빙 파일을 삭제하지 못했습니다.", error); }
    }
}
