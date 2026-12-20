# N64 SRAM-Save-Patches: Spielstände ohne Controller Pak

Diese Patches bauen ein **virtuelles Controller Pak** in zwei PAL-Spiele für das Nintendo 64 ein.
Das Pak steckt immer in **Controller 1** und speichert seine 32 KB im SRAM des Moduls
(bei Emulator bzw. Flashcart als `.sra`-Datei). Ein echtes Controller Pak wird nicht mehr gebraucht.

Enthalten:

| Spiel | Region | Ordner |
|---|---|---|
| San Francisco Rush: Extreme Racing | PAL (NSFP) | `SF Rush (PAL)` |
| FIFA: Road to World Cup 98 | PAL (N8IP) | `FIFA 98 (PAL)` |

Die Patches enthalten keine ROM und keinen Code der Spiele, nur die eigenen Änderungen. Man braucht eine eigene ROM-Datei des Originalspiels.

## Welche ROM passt?

Es gibt je einen Patch für das Format `.n64` (byte-swapped) und `.z64` (big-endian).
Vor dem Patchen die CRC32 der eigenen ROM prüfen (z. B. zeigt Rom Patcher JS sie an).

### San Francisco Rush (PAL)

| ROM-Format | CRC32 vorher | Patch | CRC32 nachher |
|---|---|---|---|
| `.n64` | `78CD03C9` | `SF_Rush_PAL_SRAM-Save_(fuer_.n64-Datei).bps` | `3B2B4AB3` |
| `.z64` | `E064962A` | `SF_Rush_PAL_SRAM-Save_(fuer_.z64-Datei).bps` | `64E2EEE3` |

### FIFA: Road to World Cup 98 (PAL)

| ROM-Format | CRC32 vorher | Patch | CRC32 nachher |
|---|---|---|---|
| `.n64` | `2D49F99A` | `FIFA98_PAL_SRAM-Save_(fuer_.n64-Datei).bps` | `604F108E` |
| `.z64` | `137CB3CC` | `FIFA98_PAL_SRAM-Save_(fuer_.z64-Datei).bps` | `8BC5CEC4` |

Die FIFA-ROM bleibt 12 MB groß.

## Anwenden

1. Rom Patcher JS öffnen (https://www.marcrobledo.com/RomPatcher.js/) oder Flips verwenden.
2. Eigene ROM auswählen und prüfen, dass die CRC32 zur Tabelle passt.
3. Den passenden `.bps`-Patch auswählen und anwenden.
4. Die gepatchte ROM im Emulator oder auf dem Flashcart starten.

## Speichertyp

- **SRAM 256 Kbit (32 KB)**.
- Der ROM-Header ist als "Advanced Homebrew Header" markiert (ID `ED`, Byte 0x3F = 0x30).
  Damit wählen z. B. SummerCart64, EverDrive-Menü, ares und mupen64plus SRAM automatisch.
- Wenn Emulator oder Flashcart das nicht erkennt: Speichertyp von Hand auf **SRAM 32K** stellen.
- Beim ersten Start wird das virtuelle Pak automatisch leer formatiert.

## Einschränkungen

- **Kein Rumble Pak an Controller 1**, denn dort steckt das virtuelle Pak.
  Controller 2 bis 4 funktionieren unverändert, auch mit echten Controller Paks und Rumble Paks.
- Nur für Emulator oder Flashcart. Ein Originalmodul hat kein SRAM.
- **Beide Patches wurden auf echter Hardware erfolgreich getestet** (Nintendo 64 mit SummerCart64). Außerdem getestet in mupen64plus (Speichern, Neustart, Laden). Nicht getestet in Project64 und ares. Rückmeldungen sind willkommen.
- SF Rush: Das Spiel schreibt einen neuen Spieler erst beim Start des ersten Rennens fest. Wer direkt
  nach dem Anlegen ausschaltet, bekommt beim nächsten Start "Note damaged". Das ist beim Original mit
  echtem Pak genauso.
- FIFA 98: Speichern und Laden wie gewohnt über die Disketten-Symbole (z. B. in "Road to World Cup 98").
  Der Patch ist rund 2 KB groß und enthält keinen Code des Spiels.

## Technik (kurz)

Beide Spiele nutzen dieselbe libultra-Version. Gepatcht wurden:

- `__osContRamRead` / `__osContRamWrite`: Zugriffe auf Kanal 0 gehen per PI-DMA ins SRAM (0x08000000).
- `__osPfsGetStatus`: Kanal 0 meldet immer "Pak vorhanden" und formatiert bei Bedarf.
- `__osContGetInitData`: setzt für Controller 1 das Bit "Pak eingesteckt".

Der neue Code steht in Funktionen, die das Spiel nicht nutzt (SF Rush: `osPfsIsPlug`, `osCartRomInit`,
`osDriveRomInit`; FIFA 98: `osPfsIsPlug`, `osMotorStop`, `osMotorStart`). Bei FIFA 98 ist der Hauptcode
mit EAs RefPack komprimiert. Der Patch kodiert nur die Stellen des komprimierten Datenstroms neu, die von den
Änderungen berührt werden; alles andere kommt aus der eigenen ROM.
