# Per-vehicle DTC packs & CAN path analysis

Two features, built together:

1. **"Each car has its own DTC file."** A per-vehicle pack chain, resolved
   from make/model/year, with mandatory provenance.
2. **"Analysis for all what is in the CAN path."** Root-cause separation and
   module propagation across the bus.

---

## The resolution chain

```
ACP envelope.vehicle.token
  -> vehicleTokens/{token}        (module 1: Authentication)
  -> vehicleRegistry/{vehicleId}  (module 3: Vehicles)
  -> make / model / year
  -> VehicleProfile               (topology + ordered pack list)
       |
       +-> mitsubishi.lancer.2008-2016   (manufacturer, if loaded)
       +-> generic.sae-j2012             (71 codes, always)
       +-> structural decode             (honest fallback, inferred: true)
```

**The phone changes by zero lines.** It sends an opaque code and an opaque
token, exactly as it does today. The cloud already knows the car. This is
GP-1 paying for itself.

An unregistered legacy token resolves to `DEFAULT_PROFILE` → generic pack
only, and the response says so in `analysis.notesAr`.

---

## What a pack file looks like

A pack is a JSON document. Registering a licensed one requires **no code
change**:

```ts
registry.register(loadPackFromJson(JSON.parse(fs.readFileSync(path, 'utf8'))));
```

Format:

```json
{
  "packId": "mitsubishi.lancer.2008-2016",
  "scope": "manufacturer",
  "provenance": {
    "source": "<vendor name and document reference>",
    "license": "licensed",
    "revision": "2026.03",
    "verifiedAt": "2026-07-09"
  },
  "entries": {
    "P1601": {
      "titleAr": "...",
      "descriptionAr": "...",
      "severity": "WARNING",
      "recommendedActionAr": "...",
      "system": "powertrain",
      "module": "ECM",
      "causes": ["P0300"]
    }
  }
}
```

| Field | Notes |
| --- | --- |
| `severity` | `CRITICAL` / `WARNING` / `INFO`. Rejected if anything else. |
| `system` | `powertrain` / `chassis` / `body` / `network` |
| `module` | Optional. Derived from the code when omitted. For a U-code this is the module that went **silent**. |
| `causes` | Directed edges, cause → effect. Every entry validated as a real DTC. |

The loader rejects: missing provenance, bad severity, malformed DTC keys,
malformed causal edges. Nothing is coerced.

---

## The Arabic overlay (`automind.arabic-core.v1`)

A fourth pack sits between the curated 71 and the community tiers. It
carries the maintainer's **Arabic text for ~2,070 codes** (from
`Fault Codes.xlsx`) that the community tiers only had in English.

| | |
| --- | --- |
| Position | after `generic.sae-j2012`, before `community.core.generic.v1` |
| Severity | **always null.** The workbook has none and none is invented, so the phone still shows `severityKnown: false` |
| `brandVerified` | copied from the community pack's own classification: generic → `true`, manufacturer / unknown → `false` |
| Codes defined two ways | the B13xx airbag block appears twice in the workbook with different definitions; **both are kept**, joined as "… (أو حسب الماركة: …)", as a hint |
| New to the cloud | `B1101`, `B1102`, `B1111`, `B1112`, `P1552`, `P1553`, `P1665` |
| Provenance | `public-standard`, `verifiedAt: null` (same honesty as the curated pack) |

**A brandless hint keeps its Arabic (REQ-PACK-016).** The resolver used to
replace a manufacturer-range hint's text with the generic structural
sentence, so those codes reached the driver in English. It now keeps the
hint's Arabic and appends one line saying the description is indicative and
not confirmed for the driver's make. The phone does not render
`brandVerified`, so the caveat travels in the text itself.

Priority is now: curated 71 → Arabic overlay → community generic →
community manufacturer → structural decode.

## The three-tier trust model (community pack integrated)

The community core pack (`dtc-core-pack-v1.json`, 4,654 codes) is loaded at
boot and split into two tiers. Together with the curated pack, resolution
now works across three trust levels, first match wins:

| Priority | Pack | Codes | Text | Severity | Authoritative? |
| --- | --- | --- | --- | --- | --- |
| 1 | `generic.sae-j2012` (curated) | 71 | Arabic | assigned (unreviewed) | yes |
| 2 | `community.core.generic.v1` (python-OBD) | 2,066 | English | **null** | yes, description only |
| 3 | `community.core.manufacturer.v1` (mytrile) | 2,588 | English | **null** | **NO — brandless hint** |

Every `DiagnosisReport` now carries honesty flags for the mobile UI:

```json
{
  "code": "P0001",
  "severity": "WARNING",
  "severityKnown": false,     // placeholder, NOT an assessment
  "reviewed": false,          // no technician signed off
  "brandVerified": true,      // generic codes are brand-universal
  "descriptionLang": "en"     // no Arabic authored yet
}
```

Rules the resolver enforces (REQ-PACK-012/013):

- **Severity is never invented.** A null severity is presented as WARNING
  for display but flagged `severityKnown: false`. The app must not render
  a red critical banner for it.
- **A brandless manufacturer code never wins.** P1101 means different
  things on Ford and Toyota. Such codes resolve as `inferred: true`,
  `brandVerified: false` — a hint merged with the structural decode, never
  an authoritative diagnosis.
- **Curated beats community for the same code.** Our 71 keep their Arabic
  and causal edges; the community import fills the gaps around them.

Verified live: `/healthz` reports **4,667 distinct codes** across 4 packs (4,660 before the Arabic overlay added seven).

### Promoting a community code to authoritative

1. Assign a brand: move the entry into a brand pack
   (`mitsubishi.lancer.2008-2016`) with `brandVerified: true`.
2. Translate to Arabic (`titleAr`, `descriptionAr`, `recommendedActionAr`).
3. Assign severity and have a technician review it
   (`reviewStatus: 'reviewed'`).
4. Register that pack above the community tiers. No other code changes.

## What this repository actually contains

**No DTC library was downloaded. None exists here.**

| | Source | Reviewed? |
| --- | --- | --- |
| Code assignments (P0301 = cyl 1 misfire) | SAE J2012, public standard | n/a |
| Arabic text | authored in-house | no |
| **`severity` ratings** | **engineering judgment** | **no** |
| Causal edges | engineering judgment | no |
| Manufacturer packs | **nothing shipped** | n/a |

SAE J2012 defines what a code *means*. **It does not define severity.**
Nobody standardised `CRITICAL`. We chose it. Severity is the field that
tells a human being whether it is safe to drive their car.

`generic.sae-j2012` therefore carries `verifiedAt: null`, and the server
prints this on every boot:

```
[packs] "generic.sae-j2012" is UNREVIEWED (verifiedAt=null). Its severity
        ratings are engineering judgment, not signed off by a qualified
        technician.
```

That date stays null until a qualified technician signs off on the severity
column. Do not set it because the pack "looks finished".

### A further caveat on C and B codes

`P0xxx` generic codes are genuinely universal — P0301 means the same thing
on every OBD-II car. **`C0xxx` and `B0xxx` "generic" codes are not.** Their
assignments derive largely from GM practice and are implemented
inconsistently across manufacturers. The six chassis and body entries in
this pack (`C0035`, `C0040`, `C0045`, `C0050`, `B0001`, `B0010`) are
materially less trustworthy than the P-codes and should be the first thing
a reviewer checks.

---

## Provenance is enforced in code, not in a policy document

```ts
if (isProduction && pack.provenance.license === 'unverified') throw ...
```

`severity` decides whether we tell a human being it is safe to drive their
car. A wrong `CRITICAL` costs a tow. A wrong `INFO` on a misfire costs a
catalytic converter, or worse.

So a pack of unknown origin **cannot boot in production**. Load it in dev,
verify it, mark it `licensed`, then ship. Seventy-one codes you can defend
beat five thousand you scraped.

The `generic.sae-j2012` pack declares its split honestly: SAE owns the code
assignments, the Arabic was authored in-house.

---

## No manufacturer data is shipped

The Lancer profile is registered. It **requests**
`mitsubishi.lancer.2008-2016`. That pack is not in this repository, because
no licensed Mitsubishi service data is, and inventing severity ratings for a
car someone actually drives is not acceptable.

The response tells you exactly what is missing:

```json
"packsUsed":    ["generic.sae-j2012"],
"packsMissing": ["mitsubishi.lancer.2008-2016"]
```

Drop the licensed JSON in and that line disappears. Nothing else moves.

---

## CAN path analysis

### The scenario that costs people money

Input `P0301` (misfire, cylinder 1) + `P0420` (catalyst efficiency low).

A shop reading `P0420` alone replaces the catalytic converter. The misfire
was pumping unburnt fuel into it. The new catalyst dies too.

```
rootCauses: P0301  "سبب جذري: هذا العطل يفسّر ظهور P0420."
symptoms:   P0420  causedBy [P0301]
                   "غالباً نتيجة لـ P0301 وليس عطلاً مستقلاً.
                    عالج السبب الجذري أولاً قبل استبدال أي قطعة."
```

Same two codes. The **edge** between them is the entire difference.

### Propagation across the bus

Input `U0100` (lost communication with ECM) + `P0700` + `C0035`.

```
offlineModules:  [ECM]
rootCauses:      U0100 (explains P0700), C0035 (independent)
symptoms:        P0700 <- U0100
affectedModules: ECM  OFFLINE [safety]
                 ABS          [safety]  depends on ECM
                 EPS          [safety]  depends on ECM  <- reported NO code
                 IPC                    depends on ECM  <- reported NO code
                 TCM                    depends on ECM
```

`EPS` and `IPC` threw nothing. They are degraded anyway, because the module
they depend on is silent. **That is the analysis a list of codes can never
give you**, and it is why `C0035` is correctly left as its own root cause
rather than blamed on the ECM.

Everything is deterministic. No AI, no probability. Every claim traces to a
causal edge or a topology dependency, both of which are data you can read
and argue with.

### Causal edges (all generic, all defensible)

| Cause | Effect |
| --- | --- |
| `P0300`–`P0312` misfire | `P0420`, `P0430` catalyst |
| `P0171` / `P0174` lean | `P0300` misfire |
| `P0172` / `P0175` rich | `P0420` / `P0430` |
| `P0101`–`P0103` MAF | `P0171`, `P0172` |
| `P0133` / `P0135` / `P0141` O2 | `P0420` |
| `P0335` CKP, `P0016` correlation, `P0011` VVT | `P0300` |
| `U0100` / `U0101` comm loss | `P0700`, `U0155` |

Chains compose: `P0171 → P0300 → P0420` resolves to **one** root cause and
two symptoms.

---

## Honest caveats, always stated

`analysis.notesAr` is never silently empty when an assumption was made:

- vehicle unrecognised → generic pack only
- manufacturer pack not loaded → named explicitly
- topology is `default-obd2`, **not** documented bus data for that model
- safety-critical modules affected → listed

`topologySource` is a first-class field for exactly this reason. A real
per-vehicle CAN topology comes from the same licensed source as the
manufacturer DTC pack.

---

## The transport gap (read this before promising "all modules")

The analyzer can reason about `ECM`, `TCM`, `ABS`, `SRS`, `BCM`, `IPC`, `EPS`.
**The phone cannot currently read from all of them.**

Today `obd_bluetooth_datasource.dart` issues OBD-II **Mode 03**, which
returns emissions-related DTCs stored by the ECM/PCM. Chassis (`C`), body
(`B`) and many network (`U`) codes generally require *enhanced* per-module
diagnostic requests — UDS `0x19 02` addressed to each ECU — and support
varies by adapter and by vehicle. Cheap ELM327 clones often cannot do it.

So today the analyzer is richer than its input. That is forward-compatible,
not broken: when the transport layer gains per-module UDS requests, the
analysis gets sharper with **zero cloud changes**. But do not tell a customer
AutoMind reads their airbag module until the transport does.

---

## Verified

```
tsc --noEmit (strict) ....................... 0 errors
node --test dist/packs.test.js .............. 19/19 pass
node --test dist/platform.test.js ........... 11/11 pass  (no regression)
```

Live over HTTP:

| Check | Result |
| --- | --- |
| Lancer registered → profile matched | `mitsubishi.lancer.2008-2016` |
| Missing manufacturer pack | reported by name |
| `P0301 + P0420` | root `P0301`, symptom `P0420` |
| `P0171 + P0300 + P0420` | root `P0171`, two symptoms |
| `U0100 + P0700 + C0035` | roots `U0100`, `C0035`; `EPS`/`IPC` degraded silently |
| Unverified pack in production | **refuses to register** |
| Manufacturer pack vs generic, same code | manufacturer wins |
| Legacy unregistered token | still 200, generic pack, note emitted |
| Replay ×3 idempotency | `totalDiagnostics` stayed 1 |
