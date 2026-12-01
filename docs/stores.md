# Naar TestFlight en Google Play

Wat al klaarstaat (fleetly#24): de naam Fleetly, een voorlopig icoon en splash in Fleetly-rood, `eas.json` met drie profielen, en `expo-dev-client` voor ontwikkelbuilds. De template-bestanden van Expo zijn weg.

Wat nog moet, en van wie.

## 1. Beslissen (Menua)

- **Bundle-id**: `be.<bedrijf>.fleetly`. Eén keer kiezen; na de eerste upload naar de stores kan het niet meer veranderen. Zet het dan in `app.json`:
  ```json
  "ios": { "bundleIdentifier": "be.<bedrijf>.fleetly", "supportsTablet": false },
  "android": { "package": "be.<bedrijf>.fleetly", ... }
  ```
- **Accounts**: Apple Developer Program (99 dollar per jaar, op naam van het bedrijf) en Google Play Console (eenmalig 25 dollar).
- **Icoon**: het huidige is voorlopig (wit F op rood, zoals in het panel). Vervangen zodra de huisstijl vastligt (ontwerptickets #32 tot #34).

## 2. Expo-project koppelen (eenmalig)

```bash
npm install -g eas-cli
eas login
eas init            # maakt het project op expo.dev en zet extra.eas.projectId in app.json
```

## 3. Omgevingsvariabelen op expo.dev

Per omgeving (development, preview, production), onder Project > Environment variables. Zonder deze waarden praat de app met `localhost`.

| Naam | Waarde |
| --- | --- |
| `EXPO_PUBLIC_API_URL` | bv. `https://fleetly-api.onrender.com/api/v1` |
| `EXPO_PUBLIC_SUPABASE_AUTH_URL` | `https://<project>.supabase.co/auth/v1` |
| `EXPO_PUBLIC_SUPABASE_ANON_KEY` | de publishable key van Supabase |

Dit zijn publieke waarden (ze zitten in de app), geen geheimen.

## 4. Bouwen

| Profiel | Waarvoor | Commando |
| --- | --- | --- |
| development | eigen ontwikkelbuild met hot reload | `eas build --profile development --platform ios` |
| preview | testen op toestellen, Android als APK | `eas build --profile preview --platform all` |
| production | naar de stores, buildnummer telt zelf op | `eas build --profile production --platform all` |

Gratis bij EAS: 30 builds per maand (15 voor iOS), in een wachtrij.

## 5. Indienen

```bash
eas submit --platform ios       # naar TestFlight
eas submit --platform android   # naar Google Play (eerste keer: handmatig uploaden in de Play Console)
```

Voor de review van Apple en Google: reken op enkele dagen. Beide vragen een privacybeleid (URL) en, omdat de app de camera gebruikt, de uitleg die al in `app.json` staat.
