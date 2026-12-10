package io.github.cjsan30.shinhanhae.calculator;

import android.app.Activity;
import android.content.Intent;
import android.graphics.Rect;
import android.net.Uri;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.mlkit.vision.common.InputImage;
import com.google.mlkit.vision.text.TextRecognition;
import com.google.mlkit.vision.text.Text;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import com.google.mlkit.vision.text.TextRecognizer;
import com.google.mlkit.vision.text.korean.KoreanTextRecognizerOptions;

@CapacitorPlugin(name = "PolicyOcr")
public class PolicyOcrPlugin extends Plugin {
    @com.getcapacitor.PluginMethod
    public void pickAndRecognize(PluginCall call) {
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
        intent.setType("image/*");
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        startActivityForResult(call, intent, "imageSelected");
    }

    @ActivityCallback
    private void imageSelected(PluginCall call, ActivityResult result) {
        if (call == null) return;
        if (result.getResultCode() != Activity.RESULT_OK || result.getData() == null || result.getData().getData() == null) {
            call.reject("No image selected");
            return;
        }
        recognize(call, result.getData().getData());
    }

    private static final class OcrLine {
        final String value;
        final Rect bounds;

        OcrLine(String value, Rect bounds) {
            this.value = value;
            this.bounds = bounds;
        }
    }

    /**
     * Every recognized line with its position on the image. Reading the plan table is done in
     * TypeScript from these boxes (domain/planOcr.ts), so it can tell the amount column from the
     * ratio column and the notes below the table.
     */
    static com.getcapacitor.JSArray toLineBoxes(Text result) {
        com.getcapacitor.JSArray lines = new com.getcapacitor.JSArray();
        for (Text.TextBlock block : result.getTextBlocks()) {
            for (Text.Line line : block.getLines()) {
                Rect bounds = line.getBoundingBox();
                if (bounds == null || line.getText().trim().isEmpty()) continue;
                JSObject item = new JSObject();
                item.put("text", line.getText());
                item.put("left", bounds.left);
                item.put("top", bounds.top);
                item.put("right", bounds.right);
                item.put("bottom", bounds.bottom);
                lines.put(item);
            }
        }
        return lines;
    }

    /** Screenshots narrower than this are enlarged before OCR; small plan text is misread otherwise. */
    static final int MIN_OCR_WIDTH = 1440;

    /** Larger images are reduced to this many pixels (64 MB as a bitmap): a 50 MP photo decoded whole could run out of memory. */
    static final long MAX_OCR_PIXELS = 16_000_000L;

    /**
     * The size to decode an image at, or null to keep it: narrower than [MIN_OCR_WIDTH] is enlarged, and
     * anything over [MAX_OCR_PIXELS] (after enlarging) is reduced to fit, keeping its shape (error catalog E07).
     */
    static int[] decodeSize(int width, int height) {
        if (width <= 0 || height <= 0) return null;
        double scale = width < MIN_OCR_WIDTH ? (double) MIN_OCR_WIDTH / width : 1.0;
        double pixels = (double) width * height * scale * scale;
        if (pixels > MAX_OCR_PIXELS) scale *= Math.sqrt(MAX_OCR_PIXELS / pixels);
        if (scale == 1.0) return null;
        return new int[] { Math.max(1, (int) Math.floor(width * scale)), Math.max(1, (int) Math.floor(height * scale)) };
    }

    /**
     * The image to recognize, at [decodeSize]. Images narrower than [MIN_OCR_WIDTH] are scaled up first: device
     * runs with the plan screenshot (docs/10, 2026-11-16) read 720 and 1080 px images correctly
     * only after enlarging. ImageDecoder applies the photo's rotation.
     */
    static InputImage preparedImage(android.content.Context context, Uri uri) throws java.io.IOException {
        android.graphics.Bitmap bitmap = android.graphics.ImageDecoder.decodeBitmap(
            android.graphics.ImageDecoder.createSource(context.getContentResolver(), uri),
            (decoder, info, source) -> {
                decoder.setAllocator(android.graphics.ImageDecoder.ALLOCATOR_SOFTWARE);
                int[] size = decodeSize(info.getSize().getWidth(), info.getSize().getHeight());
                if (size != null) decoder.setTargetSize(size[0], size[1]);
            });
        return InputImage.fromBitmap(bitmap, 0);
    }

    /** Shared with the verification build's batch reader so both read the plan the same way. */
    static String toVisualRows(Text result) {
        List<OcrLine> lines = new ArrayList<>();
        for (Text.TextBlock block : result.getTextBlocks()) {
            for (Text.Line line : block.getLines()) {
                Rect bounds = line.getBoundingBox();
                if (bounds != null && !line.getText().trim().isEmpty()) lines.add(new OcrLine(line.getText(), bounds));
            }
        }
        lines.sort(Comparator.comparingInt((OcrLine line) -> line.bounds.centerY()).thenComparingInt(line -> line.bounds.left));

        List<List<OcrLine>> rows = new ArrayList<>();
        for (OcrLine line : lines) {
            if (rows.isEmpty()) {
                List<OcrLine> first = new ArrayList<>();
                first.add(line);
                rows.add(first);
                continue;
            }
            List<OcrLine> current = rows.get(rows.size() - 1);
            int rowCenter = current.stream().mapToInt(item -> item.bounds.centerY()).sum() / current.size();
            if (Math.abs(line.bounds.centerY() - rowCenter) <= 32) current.add(line);
            else {
                List<OcrLine> next = new ArrayList<>();
                next.add(line);
                rows.add(next);
            }
        }

        StringBuilder output = new StringBuilder();
        for (List<OcrLine> row : rows) {
            row.sort(Comparator.comparingInt(line -> line.bounds.left));
            for (OcrLine line : row) {
                if (output.length() > 0 && output.charAt(output.length() - 1) != '\n') output.append(' ');
                output.append(line.value);
            }
            output.append('\n');
        }
        return output.toString().trim();
    }
    /** Decoding a large photo takes seconds; it runs here instead of the main thread, which froze the screen (error catalog E07). */
    private static final java.util.concurrent.ExecutorService DECODER = java.util.concurrent.Executors.newSingleThreadExecutor();

    private void recognize(PluginCall call, Uri uri) {
        DECODER.execute(() -> recognizeNow(call, uri));
    }

    private void recognizeNow(PluginCall call, Uri uri) {
        try {
            InputImage image = preparedImage(getContext(), uri);
            TextRecognizer recognizer = TextRecognition.getClient(new KoreanTextRecognizerOptions.Builder().build());
            recognizer.process(image)
                .addOnSuccessListener(text -> {
                    JSObject output = new JSObject();
                    output.put("text", toVisualRows(text));
                    output.put("lines", toLineBoxes(text));
                    call.resolve(output);
                    recognizer.close();
                })
                .addOnFailureListener(error -> {
                    recognizer.close();
                    call.reject("Text recognition failed", error);
                });
        } catch (Exception error) {
            call.reject("Unable to read image", error);
        }
    }
}