# Clubhouse IQ for iPhone

Native shell around the hosted app: NFC equipment tags, push alerts, offline records, home and lock screen widgets, on-device nameplate and barcode reading (Apple Vision), Face ID lock, Share to Clubhouse IQ, Siri shortcuts, and Course IQ in a frame.

- Source: `project.yml` (XcodeGen), `App/`, `Widget/`, `ShareExtension/`, `Shared/` (privacy manifest).
- `.github/workflows/iphone.yml` compiles it on a cloud Mac and runs it in a simulator on every change. No Mac needed.
- Store setup, listing text and review notes: `docs/app-stores.md`.
- A simulator can't test NFC, alerts from Apple's servers, the camera or Face ID. Check those on a real iPhone through TestFlight.
