package fr.leptigrp.app;

import android.app.job.JobParameters;
import android.app.job.JobService;
import android.content.Context;

/** Mise à jour en arrière-plan, puis widgets redessinés */
public class SyncJob extends JobService {
    @Override public boolean onStartJob(JobParameters params) {
        Context app = getApplicationContext();
        new Thread(() -> {
            boolean ok = Sync.run(app);
            Season.apply(app);
            BaseWidget.redrawAll(app);
            jobFinished(params, !ok);
        }).start();
        return true;
    }
    @Override public boolean onStopJob(JobParameters params) { return true; }
}
