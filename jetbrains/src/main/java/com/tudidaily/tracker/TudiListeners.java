package com.tudidaily.tracker;

import com.intellij.openapi.editor.Document;
import com.intellij.openapi.editor.event.DocumentEvent;
import com.intellij.openapi.editor.event.DocumentListener;
import com.intellij.openapi.fileEditor.FileDocumentManagerListener;
import com.intellij.openapi.fileEditor.FileEditorManagerEvent;
import com.intellij.openapi.fileEditor.FileEditorManagerListener;
import com.intellij.openapi.vfs.newvfs.BulkFileListener;
import com.intellij.openapi.vfs.newvfs.events.VFileContentChangeEvent;
import com.intellij.openapi.vfs.newvfs.events.VFileCreateEvent;
import com.intellij.openapi.vfs.newvfs.events.VFileEvent;
import java.util.List;
import org.jetbrains.annotations.NotNull;

/**
 * The moments that become heartbeats, registered in plugin.xml: typing, saving and switching files, and files another
 * program wrote (an AI agent in a terminal), which are AI heartbeats.
 */
public final class TudiListeners {
    private TudiListeners() {
    }

    public static final class Typing implements DocumentListener {
        @Override
        public void documentChanged(@NotNull DocumentEvent event) {
            TudiTracker.getInstance().documentChanged(event.getDocument(), event.getOldFragment(), event.getNewFragment());
        }
    }

    public static final class Saving implements FileDocumentManagerListener {
        @Override
        public void beforeDocumentSaving(@NotNull Document document) {
            TudiTracker.getInstance().documentSaved(document);
        }
    }

    public static final class Switching implements FileEditorManagerListener {
        @Override
        public void selectionChanged(@NotNull FileEditorManagerEvent event) {
            TudiTracker.getInstance().fileOpened(event.getNewFile());
        }
    }

    public static final class ExternalChanges implements BulkFileListener {
        @Override
        public void after(@NotNull List<? extends VFileEvent> events) {
            for (VFileEvent event : events) {
                // Only changes the IDE found on disk, never its own saves.
                if (!event.isFromRefresh() || !(event instanceof VFileContentChangeEvent || event instanceof VFileCreateEvent)) continue;
                TudiTracker.getInstance().externalWrite(event.getFile());
            }
        }
    }
}
