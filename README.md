# Fleetly mobile

De app voor chauffeurs: inschrijven met de badge, voertuig scannen, schaderegister bevestigen, rit starten, schade en incidenten melden, documenten bekijken, rit afsluiten met vier foto's. Expo SDK 54 met Expo Router. Praat alleen met de Fleetly-API en, voor het verversen van de sessie, met Supabase Auth.

De productbrief, de architectuur en de API staan in het repo `fleetly` (hier verwacht als `../fleetly`).

## Lokaal starten

1. Start in `../fleetly` de lokale Supabase-stack en de API (`npm run start:dev`, poort 3001).
2. Hier: maak `.env.local` (zie `.env.example`):

   ```
   EXPO_PUBLIC_API_URL=http://<IP van je computer>:3001/api/v1
   EXPO_PUBLIC_SUPABASE_AUTH_URL=http://<IP van je computer>:54321/auth/v1
   EXPO_PUBLIC_SUPABASE_ANON_KEY=<publishable of anon key uit `npx supabase status`>
   ```

   Op een gsm is `localhost` de gsm zelf: gebruik het IP-adres van je computer in hetzelfde wifi.

3. `npm install`, dan `npx expo start`.

Een chauffeur kan pas inloggen als een dispatcher in het admin-panel zijn toestel goedkeurt.

## Controleren

```bash
npm run lint
npx tsc --noEmit
npm test
```

Pakketten voor de app installeer je met `npx expo install`, zodat de versie bij de SDK past.

## Online

Tegen staging: zet de drie variabelen hierboven op de adressen uit `../fleetly/docs/setup.md`, stap 6. Builds voor TestFlight en Google Play komen later via EAS.
