#!/bin/bash
mkdir -p /logs/verifier
if cmp -s /app/in.txt /app/out.txt; then echo 1 > /logs/verifier/reward.txt; else echo 0 > /logs/verifier/reward.txt; fi
