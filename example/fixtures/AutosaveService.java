package com.example.demo;

import java.time.Duration;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;

// One class, two snippets. `spotlight start/end` marks the lines a page wants
// to emphasize: `wiring` spotlights the injected store and the constructor
// that receives it; `scheduling` spotlights the timer. The rest of the class
// stays visible but dimmed, so the reader keeps the context.
// extract-code wiring
// extract-code scheduling
public class AutosaveService {

    // extract-code spotlight start wiring
    private final DocumentStore store;
    // extract-code spotlight end wiring
    private final ScheduledExecutorService timer =
        Executors.newSingleThreadScheduledExecutor();

    // extract-code spotlight start wiring
    public AutosaveService(DocumentStore store) {
        this.store = store;
    }
    // extract-code spotlight end wiring

    public void start(Duration every) {
        // extract-code spotlight start scheduling
        timer.scheduleAtFixedRate(
            this::save, every.toMillis(), every.toMillis(), TimeUnit.MILLISECONDS);
        // extract-code spotlight end scheduling
    }

    // extract-code ignore
    void debugDump() {
        System.out.println(store);
    }

    private void save() {
        store.flushDirty();
    }
}
