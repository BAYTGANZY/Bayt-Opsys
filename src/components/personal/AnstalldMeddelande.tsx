import { useState } from "react";
import { toast } from "sonner";
import { Chip, P, btn, card } from "./ui";

/** Färdigt meddelande att skicka till en ny anställd för att samla in det som behövs till kontot och anställningsavtalet. */
export const ONBOARDING_MESSAGE = `Hej! 👋

Välkommen till teamet på BAYT. Det här tar dig 3 minuter — och när du är klar är allt klart: ditt konto, ditt avtal och din första stämpling.

Svara på det här meddelandet med:

1. Fullständigt namn
2. Personnummer (ÅÅMMDD-NNNN)
3. Adress, postnummer och ort
4. Mobilnummer
5. E-postadress du vill använda (den du loggar in med)
6. Närmaste anhörig: namn + telefonnummer
7. Bankkonto för lön: clearingnummer + kontonummer
8. Skatt: skattetabell eller jämkningsbeslut (har du det)

Vad händer sen?
✅ Du får ett mejl från BAYT med en knapp: "Skapa mitt konto". Tryck, välj lösenord — klart.
✅ Du stämplar in och ut direkt i mobilen. Lägg appen på hemskärmen så är den alltid en tumme bort.
✅ Ditt anställningsavtal skrivs ut och skrivs under tillsammans med oss.

Skicka uppgifterna idag, så är ditt konto klart i morgon.

Frågor? Bara svara här.

Välkommen ombord!
/BAYT`;

export function AnstalldMeddelande() {
  const [open, setOpen] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(ONBOARDING_MESSAGE);
      toast.success("Meddelandet är kopierat.");
    } catch {
      toast.error("Kunde inte kopiera. Markera texten och kopiera själv.");
    }
  };
  return (
    <div style={{ ...card, marginBottom: 16 }}>
      <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
        <div style={{ flex: 1, minWidth: 220 }}>
          <div style={{ fontFamily: "Outfit, sans-serif", fontSize: 16, fontWeight: 600, color: P.ink }}>Meddelande till ny anställd <Chip bg={P.soft} fg={P.green}>Färdigt att skicka</Chip></div>
          <div style={{ fontSize: 13, color: P.muted, marginTop: 2 }}>Ber om allt som behövs för kontot och anställningsavtalet.</div>
        </div>
        <button type="button" style={btn("primary")} onClick={copy}>Kopiera meddelandet</button>
        <button type="button" style={btn()} onClick={() => setOpen((v) => !v)}>{open ? "Dölj" : "Visa texten"}</button>
      </div>
      {open && <pre style={{ whiteSpace: "pre-wrap", fontFamily: "inherit", fontSize: 14, lineHeight: 1.55, background: P.soft, border: `1px solid ${P.line}`, borderRadius: 10, padding: 14, margin: "14px 0 0", color: P.ink }}>{ONBOARDING_MESSAGE}</pre>}
    </div>
  );
}
