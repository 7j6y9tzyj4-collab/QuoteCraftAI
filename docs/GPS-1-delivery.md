# GPS-1 phone delivery contract

The server changes in GPS-1s precede the iPhone implementation. Never store raw phone coordinates. Queue distance, accuracy and timestamps with the original event identity.

* Read the authenticated zone response on startup and refresh. Respect its delivery mode, region list and sample limits. Keep the worker, device, event type, assignment and eid stable across retries and supplements.
* On wake, persist the event immediately and request a position immediately. Target the first fresh measurement within 30 seconds of firedAt. iOS cannot guarantee this deadline. Record missing measurements and the actual delay to the first fresh fix in GPS health. A cached position from before wake does not satisfy this latency metric.
* For two_step, start delivery without waiting for the fix. Send the first measurement as soon as available with supplement=true and the same eid. The independent dwell measurement after 3–5 minutes must have a newer fixAt. Never substitute reception time for measurement time.
* For with_fix (off), send a complete event in one request using dist, acc and fixAt. The server accepts samples up to 300 seconds old with accuracy up to 200 metres for both directions. A missing or unusable fix must still be reported for manual review. Never manufacture a position.
* Persist each part until acknowledged. Retry transient 409 (missing or pending primary) after ensuring the primary is delivered. Quarantine an identity mismatch for review instead of retrying indefinitely. Retry network errors, 429 and 5xx with bounded backoff. Preserve original times during offline replay.
* Compare start times for legacy and new decisions per visit in the shadow report. Report missing, delayed and over-30-second fixes separately. Test immediate delivery, app suspension, absence of a fix, offline replay, and both 409 cases on device.

The morning review job runs daily at 13:00 UTC and the existing evening job at 01:00 UTC. Both check unresolved events at least ten minutes old. Only the evening job handles open shifts. Scheduling and push delivery are best effort.
