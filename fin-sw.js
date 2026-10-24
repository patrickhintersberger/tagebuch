// Service Worker nur für die Finanzen-App (Bereich ./finanzen.html). Eigene Registrierung, damit die Finanzen-App ihre
// eigene Push-Anmeldung beim CRM hat (neue Bankbuchungen) – Daily behält seine Anmeldung für die tägliche Erinnerung.
// Sonst alles wie sw.js (Offline-Speicher, Mitteilungen).
importScripts('sw.js');
