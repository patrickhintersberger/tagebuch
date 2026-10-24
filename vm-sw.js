// Service Worker nur für die Vermietungs-App (Bereich ./vermietung.html), damit sie wie die Finanzen-App als eigene App
// mit eigenem Symbol installiert werden kann. Sonst alles wie sw.js (Offline-Speicher).
importScripts('sw.js');
