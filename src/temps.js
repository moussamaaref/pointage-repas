'use strict';
// Outils de date/heure en heure locale du poste du restaurant.
const pad = (n) => String(n).padStart(2, '0');

const dateLocale = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const heureLocale = (d) => `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
const horodatage = (d) => `${dateLocale(d)} ${heureLocale(d)}`;

/** "HH:MM" -> minutes depuis minuit */
function minutes(hhmm) {
  const m = /^(\d{1,2}):(\d{2})/.exec(String(hhmm || ''));
  if (!m) return null;
  return Number(m[1]) * 60 + Number(m[2]);
}

function ajouterJours(dateStr, n) {
  const [y, m, j] = dateStr.split('-').map(Number);
  const d = new Date(y, m - 1, j + n, 12);
  return dateLocale(d);
}

function jourSemaine(dateStr) {
  const [y, m, j] = dateStr.split('-').map(Number);
  return new Date(y, m - 1, j, 12).getDay();
}

/** Accepte une Date, un nombre (ms) ou une chaîne "YYYY-MM-DD HH:MM:SS" / ISO. */
function versDate(v) {
  if (v == null || v === '') return new Date();
  if (v instanceof Date) return v;
  if (typeof v === 'number') return new Date(v);
  const s = String(v).trim();
  const m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?$/.exec(s);
  if (m) return new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] || 0));
  const d = new Date(s);
  return isNaN(d) ? new Date() : d;
}

module.exports = { pad, dateLocale, heureLocale, horodatage, minutes, ajouterJours, jourSemaine, versDate };
