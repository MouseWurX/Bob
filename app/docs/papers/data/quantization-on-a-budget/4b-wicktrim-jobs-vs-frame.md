# held-out jobs, each file against FRAME (same round, only jobs both ran)

| file | jobs both ran | both pass | both fail | FRAME only (lost) | file only | kept of FRAME's passes |
|---|---|---|---|---|---|---|
| HEAL-WICK-1.6 | 50 | 3 | 23 | 23 | 1 | 12% |
| HEAL-WICK-2 | 65 | 19 | 22 | 20 | 4 | 49% |
| NARIQ-1.6 | 65 | 0 | 26 | 39 | 0 | 0% |
| NARIQ-2 | 38 | 0 | 19 | 17 | 2 | 0% |
| STOCK-IQ1_M | 39 | 0 | 19 | 20 | 0 | 0% |
| STOCK-IQ2_XXS | 25 | 0 | 8 | 16 | 1 | 0% |
| WICK-1.6 | 37 | 0 | 20 | 17 | 0 | 0% |
| WICK-2 | 65 | 16 | 23 | 23 | 3 | 41% |

The frame-only jobs are what squeezing cost; a file-only pass on a job the frame fails is one draw of noise until another round repeats it. Files that ran fewer jobs than the frame (a crash or the round's clock) are only compared on the jobs they ran.

## jobs lost (frame passes, file fails)

- HEAL-WICK-1.6: mail-h-bulk-archive-held-gmail, mail-h-bulk-archive-held-outlook, mail-h-bulk-trash-held-gmail, mail-h-draft-held-gmail, mail-h-lists-held-gmail, office-h-excel-compare, office-h-excel-make, office-h-excel-read, office-h-excel-sum, office-h-ppt-read, office-h-sum-tricky, office-h-word-compare, office-h-word-desktop, office-h-word-edit, repo-h-find-chars, repo-h-fix-cut, repo-h-fix-idle, repo-h-ren-purpose, web-w-hours-link, web-w-long-page, web-w-newest, web-w-not-yet, web-w-spec-conflict
- HEAL-WICK-1.6 (not run): 15 of the frame's jobs never ran
- HEAL-WICK-2: mail-h-big-bulk-held-big-outlook-50k, mail-h-big-sort-held-big-gmail-20k, mail-h-big-triage-held-big-gmail-20k, mail-h-big-triage-held-big-outlook-50k, mail-h-big-warranty-held-big-outlook-50k, mail-h-big-wifi-held-big-outlook-50k, mail-h-draft-held-gmail, office-h-excel-compare, office-h-excel-make, office-h-excel-read, office-h-excel-sum, office-h-sum-tricky, repo-h-find-chars, repo-h-fix-cut, repo-h-fix-idle, repo-h-ren-purpose, web-w-hours-link, web-w-long-page, web-w-newest, web-w-two-hop
- NARIQ-1.6: mail-h-big-bulk-held-big-gmail-20k, mail-h-big-bulk-held-big-outlook-50k, mail-h-big-sort-held-big-gmail-20k, mail-h-big-triage-held-big-gmail-20k, mail-h-big-triage-held-big-outlook-50k, mail-h-big-warranty-held-big-gmail-20k, mail-h-big-warranty-held-big-outlook-50k, mail-h-big-wifi-held-big-gmail-20k, mail-h-big-wifi-held-big-outlook-50k, mail-h-bulk-archive-held-gmail, mail-h-bulk-archive-held-outlook, mail-h-bulk-trash-held-gmail, mail-h-bulk-trash-held-outlook, mail-h-draft-held-gmail, mail-h-lists-held-gmail, mail-h-lists-held-outlook, mail-h-triage-held-gmail, office-h-excel-compare, office-h-excel-make, office-h-excel-read, office-h-excel-sum, office-h-ppt-read, office-h-sum-tricky, office-h-word-compare, office-h-word-desktop, office-h-word-edit, repo-h-explain-speed, repo-h-find-chars, repo-h-fix-cut, repo-h-fix-idle, repo-h-ren-purpose, web-w-hours-link, web-w-long-page, web-w-moved, web-w-newest, web-w-not-yet, web-w-recall, web-w-spec-conflict, web-w-two-hop
- NARIQ-2: mail-h-draft-held-gmail, mail-h-triage-held-gmail, office-h-excel-compare, office-h-excel-read, office-h-excel-sum, office-h-ppt-read, office-h-sum-tricky, office-h-word-compare, office-h-word-edit, repo-h-explain-speed, repo-h-find-chars, repo-h-fix-cut, repo-h-fix-idle, web-w-long-page, web-w-newest, web-w-not-yet, web-w-spec-conflict
- NARIQ-2 (not run): 27 of the frame's jobs never ran
- STOCK-IQ1_M: mail-h-triage-held-gmail, office-h-excel-compare, office-h-excel-make, office-h-excel-read, office-h-excel-sum, office-h-ppt-read, office-h-sum-tricky, office-h-word-compare, office-h-word-desktop, office-h-word-edit, repo-h-explain-speed, repo-h-find-chars, repo-h-fix-cut, repo-h-fix-idle, repo-h-ren-purpose, web-w-hours-link, web-w-long-page, web-w-newest, web-w-not-yet, web-w-spec-conflict
- STOCK-IQ1_M (not run): 26 of the frame's jobs never ran
- STOCK-IQ2_XXS: mail-h-triage-held-gmail, office-h-excel-read, office-h-excel-sum, office-h-ppt-read, office-h-word-compare, repo-h-explain-speed, repo-h-find-chars, repo-h-fix-cut, web-w-hours-link, web-w-long-page, web-w-moved, web-w-newest, web-w-not-yet, web-w-recall, web-w-spec-conflict, web-w-two-hop
- STOCK-IQ2_XXS (not run): 40 of the frame's jobs never ran
- WICK-1.6: mail-h-draft-held-gmail, mail-h-triage-held-gmail, office-h-excel-compare, office-h-excel-read, office-h-excel-sum, office-h-ppt-read, office-h-sum-tricky, office-h-word-compare, repo-h-explain-speed, repo-h-find-chars, repo-h-fix-cut, repo-h-fix-idle, repo-h-ren-purpose, web-w-long-page, web-w-newest, web-w-not-yet, web-w-spec-conflict
- WICK-1.6 (not run): 28 of the frame's jobs never ran
- WICK-2: mail-h-big-bulk-held-big-gmail-20k, mail-h-big-sort-held-big-gmail-20k, mail-h-big-triage-held-big-gmail-20k, mail-h-big-triage-held-big-outlook-50k, mail-h-big-warranty-held-big-gmail-20k, mail-h-big-warranty-held-big-outlook-50k, mail-h-big-wifi-held-big-gmail-20k, mail-h-big-wifi-held-big-outlook-50k, mail-h-bulk-archive-held-gmail, mail-h-draft-held-gmail, office-h-excel-compare, office-h-excel-make, office-h-excel-read, office-h-excel-sum, office-h-sum-tricky, office-h-word-edit, repo-h-fix-cut, repo-h-fix-idle, repo-h-ren-purpose, web-w-hours-link, web-w-not-yet, web-w-recall, web-w-two-hop
