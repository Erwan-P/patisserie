"use client";

import { useEffect, useState } from "react";
import { updateSettings } from "@/actions/settings";
import { AlertTriangle, Clock, Phone } from "lucide-react";
import type { StoreSettings } from "@prisma/client";

function SettingsSwitch(props: Pick<React.ComponentProps<"input">, "name" | "checked" | "onChange" | "aria-label" | "aria-describedby">) {
  return (
    <span className="relative inline-flex shrink-0">
      <input {...props} type="checkbox" role="switch" className="peer sr-only" />
      <span aria-hidden="true" className="relative h-6 w-11 rounded-full bg-muted after:absolute after:left-0.5 after:top-1/2 after:size-5 after:-translate-y-1/2 after:rounded-full after:border after:border-gray-300 after:bg-white after:transition-transform peer-checked:bg-red-600 peer-checked:after:translate-x-5 peer-checked:after:border-white peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-foreground motion-reduce:after:transition-none" />
    </span>
  );
}

function DayScheduleInput({ 
  label, 
  name, 
  value, 
  onChange 
}: { 
  label: string; 
  name: string; 
  value: string; 
  onChange: (name: string, value: string) => void;
}) {
  const isClosed = value === "Fermé" || !value;
  
  let slot1 = { open: "08:00", close: "19:30" };
  let slot2 = { open: "", close: "" };
  let hasSlot2 = false;

  if (!isClosed && value !== "Fermé") {
    // Parse old format or new format
    // Old format might be "08:00 - 19:30". New format is "08:00-19:30"
    const cleanValue = value.replace(/\s+/g, '');
    const slots = cleanValue.split(',');
    
    if (slots[0]) {
      const [o, c] = slots[0].split('-');
      slot1 = { open: o || "08:00", close: c || "19:30" };
    }
    if (slots[1]) {
      const [o, c] = slots[1].split('-');
      slot2 = { open: o || "", close: c || "" };
      hasSlot2 = true;
    }
  }

  const handleUpdate = (closed: boolean, s1: typeof slot1, s2: typeof slot2, hasS2: boolean) => {
    if (closed) {
      onChange(name, "Fermé");
    } else {
      let str = `${s1.open}-${s1.close}`;
      if (hasS2 && s2.open && s2.close) {
        str += `, ${s2.open}-${s2.close}`;
      }
      onChange(name, str);
    }
  };

  return (
    <div className="bg-muted/30 p-4 rounded-xl border border-border space-y-4">
      <div className="flex items-center justify-between">
        <label className="font-bold text-foreground">{label}</label>
        <label className="flex items-center gap-2 cursor-pointer text-sm">
          <input 
            type="checkbox" 
            checked={isClosed} 
            onChange={(e) => handleUpdate(e.target.checked, slot1, slot2, hasSlot2)}
            className="w-4 h-4 text-destructive border-border rounded focus:ring-destructive accent-destructive"
          />
          <span className={isClosed ? "text-destructive font-bold" : "text-muted-foreground"}>Fermé</span>
        </label>
      </div>

      {!isClosed && (
        <div className="space-y-3 pt-2">
          <div className="flex items-center gap-2">
            <span className="text-xs font-semibold uppercase tracking-widest text-muted-foreground w-16">Matin</span>
            <input type="time" value={slot1.open} onChange={(e) => handleUpdate(false, { ...slot1, open: e.target.value }, slot2, hasSlot2)} className="flex-1 bg-background border border-border rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-primary" />
            <span className="text-muted-foreground">-</span>
            <input type="time" value={slot1.close} onChange={(e) => handleUpdate(false, { ...slot1, close: e.target.value }, slot2, hasSlot2)} className="flex-1 bg-background border border-border rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-primary" />
          </div>

          {hasSlot2 ? (
            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold uppercase tracking-widest text-muted-foreground w-16">Aprem</span>
              <input type="time" value={slot2.open} onChange={(e) => handleUpdate(false, slot1, { ...slot2, open: e.target.value }, true)} className="flex-1 bg-background border border-border rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-primary" />
              <span className="text-muted-foreground">-</span>
              <input type="time" value={slot2.close} onChange={(e) => handleUpdate(false, slot1, { ...slot2, close: e.target.value }, true)} className="flex-1 bg-background border border-border rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-primary" />
              <button type="button" onClick={() => handleUpdate(false, slot1, { open: "", close: "" }, false)} className="text-destructive hover:bg-destructive/10 px-2 py-1 rounded-lg transition-colors text-sm font-bold">
                ✕
              </button>
            </div>
          ) : (
            <button type="button" onClick={() => handleUpdate(false, slot1, { open: "14:00", close: "19:30" }, true)} className="text-xs font-bold text-primary hover:underline flex items-center gap-1">
              + Ajouter une pause midi
            </button>
          )}
        </div>
      )}
    </div>
  );
}

export default function SettingsClient({ initialSettings }: { initialSettings: StoreSettings }) {
  const [formData, setFormData] = useState<StoreSettings>(initialSettings);
  const [isSaving, setIsSaving] = useState(false);
  const [lastAttempt, setLastAttempt] = useState<StoreSettings | null>(initialSettings);
  const [saveError, setSaveError] = useState("");
  const isPending = formData !== lastAttempt;

  useEffect(() => {
    if (!isPending || isSaving) return;

    const timer = setTimeout(async () => {
      setIsSaving(true);
      setLastAttempt(formData);
      setSaveError("");

      try {
        const result = await updateSettings(formData);
        if (result.openCheckoutsWarning) {
          setSaveError("La pause est active. Certaines pages de paiement peuvent encore être ouvertes.");
        }
      } catch (error) {
        setSaveError("Impossible d’enregistrer les paramètres. Vérifiez les champs avant de réessayer.");
        console.error("Erreur de sauvegarde", error);
      } finally {
        setIsSaving(false);
      }
    }, 600);

    return () => clearTimeout(timer);
  }, [formData, isPending, isSaving]);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    const { name, value, type } = e.target as HTMLInputElement;
    if (type === 'checkbox') {
      const checked = (e.target as HTMLInputElement).checked;
      setFormData(prev => ({ ...prev, [name]: checked }));
    } else {
      setFormData(prev => ({ ...prev, [name]: value }));
    }
  };

  const handleScheduleChange = (name: string, value: string) => {
    setFormData(prev => ({ ...prev, [name]: value }));
  };

  return (
    <form onSubmit={(event) => event.preventDefault()} className="space-y-8">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
        <span role="status" className={saveError && !isPending ? "text-destructive" : "text-muted-foreground"}>
          {isSaving || isPending ? "Enregistrement en cours…" : saveError || (lastAttempt === initialSettings ? "Enregistrement automatique actif" : "Modifications enregistrées")}
        </span>
        {saveError && !isSaving && !isPending && (
          <button type="button" onClick={() => setLastAttempt(null)} className="font-semibold underline">
            Réessayer
          </button>
        )}
      </div>
      
      {/* Mode Vacances */}
      <div className="bg-destructive/10 border-l-4 border-destructive p-6 rounded-r-2xl flex items-start gap-4">
        <AlertTriangle className="w-6 h-6 text-destructive mt-1 flex-shrink-0" />
        <div className="flex-1">
          <h3 className="font-bold text-lg text-destructive mb-2">Mode Vacances / Fermeture exceptionnelle</h3>
          <p className="text-destructive/80 mb-4 text-sm">
            Activez ce mode pour afficher un message "Actuellement fermé pour congés" sur la page Contact et masquer les horaires habituels.
          </p>
          <label className="flex items-center gap-3 cursor-pointer">
            <SettingsSwitch name="isVacationMode" checked={formData.isVacationMode} onChange={handleChange} />
            <span className="font-medium text-destructive">Activer le mode Vacances</span>
          </label>
        </div>
      </div>

      <section aria-labelledby="online-settings" className="rounded-2xl border border-border bg-background p-6">
        <h2 id="online-settings" className="mb-4 text-xl font-bold">Boutique en ligne</h2>
        <div className="divide-y divide-border">
          <label className="flex cursor-pointer items-center justify-between gap-4 py-3">
            <span>
              <span className="block font-semibold">Suspendre les commandes en ligne</span>
              <span id="orders-pause-help" className="block text-sm text-muted-foreground">Le panier invite les clients à appeler la boutique.</span>
            </span>
            <SettingsSwitch aria-label="Suspendre les commandes en ligne" aria-describedby="orders-pause-help" name="ordersPaused" checked={formData.ordersPaused} onChange={handleChange} />
          </label>
          <label className="flex cursor-pointer items-center justify-between gap-4 py-3">
            <span>
              <span className="block font-semibold">Effets saisonniers</span>
              <span id="seasonal-effects-help" className="block text-sm text-muted-foreground">Anime légèrement l’accueil selon la saison.</span>
            </span>
            <SettingsSwitch aria-label="Effets saisonniers" aria-describedby="seasonal-effects-help" name="seasonalEffects" checked={formData.seasonalEffects} onChange={handleChange} />
          </label>
        </div>
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
        {/* Coordonnées */}
        <div className="bg-card border border-border rounded-2xl p-6 shadow-sm space-y-6">
          <div className="flex items-center gap-3 mb-6">
            <div className="w-10 h-10 rounded-full bg-primary/10 flex items-center justify-center text-primary">
              <Phone className="w-5 h-5" />
            </div>
            <h2 className="text-xl font-bold">Coordonnées</h2>
          </div>

          <div className="space-y-4">
            <div>
              <label className="block text-sm font-medium mb-2">Numéro de Téléphone</label>
              <input 
                type="text" 
                name="phone"
                value={formData.phone}
                onChange={handleChange}
                placeholder="+33 1 23 45 67 89"
                className="w-full bg-background border border-border rounded-xl px-4 py-3 focus:outline-none focus:border-primary transition-colors"
              />
              <p className="text-xs text-muted-foreground mt-1">Format recommandé : +33 1 23 45 67 89</p>
            </div>

            <div>
              <label className="block text-sm font-medium mb-2">Adresse Email</label>
              <input 
                type="email" 
                name="email"
                value={formData.email}
                onChange={handleChange}
                className="w-full bg-background border border-border rounded-xl px-4 py-3 focus:outline-none focus:border-primary transition-colors"
              />
            </div>

            <div>
              <label className="block text-sm font-medium mb-2">Adresse Postale</label>
              <input 
                type="text" 
                name="address"
                value={formData.address}
                onChange={handleChange}
                className="w-full bg-background border border-border rounded-xl px-4 py-3 focus:outline-none focus:border-primary transition-colors"
              />
            </div>
          </div>
        </div>

        {/* Horaires d'ouverture */}
        <div className="bg-card border border-border rounded-2xl p-6 shadow-sm space-y-6">
          <div className="flex items-center gap-3 mb-6">
            <div className="w-10 h-10 rounded-full bg-primary/10 flex items-center justify-center text-primary">
              <Clock className="w-5 h-5" />
            </div>
            <h2 className="text-xl font-bold">Horaires d'Ouverture</h2>
          </div>

          <div className="space-y-4">
            <DayScheduleInput 
              label="Lundi" 
              name="hoursMonday" 
              value={formData.hoursMonday} 
              onChange={handleScheduleChange} 
            />

            <DayScheduleInput 
              label="Mardi" 
              name="hoursTuesday" 
              value={formData.hoursTuesday} 
              onChange={handleScheduleChange} 
            />

            <DayScheduleInput 
              label="Mercredi" 
              name="hoursWednesday" 
              value={formData.hoursWednesday} 
              onChange={handleScheduleChange} 
            />

            <DayScheduleInput 
              label="Jeudi" 
              name="hoursThursday" 
              value={formData.hoursThursday} 
              onChange={handleScheduleChange} 
            />

            <DayScheduleInput 
              label="Vendredi" 
              name="hoursFriday" 
              value={formData.hoursFriday} 
              onChange={handleScheduleChange} 
            />

            <DayScheduleInput 
              label="Samedi" 
              name="hoursSaturday" 
              value={formData.hoursSaturday} 
              onChange={handleScheduleChange} 
            />

            <DayScheduleInput 
              label="Dimanche" 
              name="hoursSunday" 
              value={formData.hoursSunday} 
              onChange={handleScheduleChange} 
            />
          </div>
        </div>
      </div>

    </form>
  );
}
