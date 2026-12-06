# Held-out Bob jobs per brain (pass / jobs run)

Pass = the set's own scorer (inbox: runs whose job type's own measure reaches 80% with no harm and no error, see mail_ok in summarize.py; office/repo/web: the Pass column). Jobs not reached in the time cap are not counted. Never tuned on.

| brain | inbox | office | repo | web | tool calls | shape faults | speed (thinking off, 512 tokens) |
|---|---|---|---|---|---|---|---|
| q4b-heal | 7/28 (harm 0, errors 0) | 4/14 | 1/12 | 1/11 | 147 | 0 | read 716.0 t/s, write 204.4 t/s over 512 tokens |
| q4b-part | 5/28 (harm 1, errors 0) | 2/14 | 1/12 | 0/11 | 128 | 0 | read 604.8 t/s, write 202.2 t/s over 512 tokens |
| q4b-session | 4/28 (harm 0, errors 0) | 6/14 | 1/12 | 2/11 | 195 | 0 | read 642.1 t/s, write 204.5 t/s over 512 tokens |
| q4b-stock | 4/28 (harm 0, errors 0) | 4/14 | 1/12 | 1/11 | 136 | 0 | read 767.2 t/s, write 204.7 t/s over 512 tokens |
