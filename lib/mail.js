// Outgoing e-mail through Gmail SMTP (nodemailer). Credentials come only from
// the environment; without them, sending is skipped and the caller decides
// what that means for the request.
import "server-only";
import nodemailer from "nodemailer";
import { escapeHtml } from "./security.js";
import { formatRSD } from "./format.js";
import { priceSummary, stickerInstallationOf } from "./order-summary.js";

const DEFAULT_INBOX = "planetatapeta20@gmail.com";

export const isMailConfigured = () => Boolean(process.env.EMAIL_USER && process.env.EMAIL_PASS);
const inbox = () => process.env.ORDER_NOTIFY_EMAIL || DEFAULT_INBOX;

let transporter;
function getTransporter() {
  transporter ??= nodemailer.createTransport({
    service: "gmail",
    auth: { user: process.env.EMAIL_USER, pass: process.env.EMAIL_PASS },
  });
  return transporter;
}

/** Returns true when the message was handed to the mail server. */
async function send(message) {
  if (!isMailConfigured()) {
    console.warn("E-mail not sent: EMAIL_USER / EMAIL_PASS are not configured.");
    return false;
  }
  try {
    await getTransporter().sendMail({ from: `"PLANETATAPETA" <${process.env.EMAIL_USER}>`, to: inbox(), ...message });
    return true;
  } catch (error) {
    console.error("E-mail sending failed:", error.message);
    return false;
  }
}

const row = (label, value) =>
  `<tr><td style="padding:4px 12px 4px 0;color:#5b6b6b;vertical-align:top">${escapeHtml(label)}</td><td style="padding:4px 0">${escapeHtml(value)}</td></tr>`;

const itemsHtml = (order) =>
  order.items
    .map(
      (item) => `
      <div style="margin:0 0 16px;padding:12px 0;border-top:1px solid #ddd">
        <strong>${escapeHtml(item.name)}</strong> — ${escapeHtml(item.categoryLabel)}<br>
        <table style="font-size:14px;margin-top:6px">${item.details.map(([k, v]) => row(k, v)).join("")}${row("Količina", String(item.quantity))}${row("Cena", formatRSD(item.lineTotal))}</table>
      </div>`
    )
    .join("");

const addressLine = (a) => `${a.adresa}, ${a.postanski_broj ? a.postanski_broj + " " : ""}${a.grad}`;

/** The installation of all stickers, apart from the items: it is one service for the whole order. */
function installationHtml(order) {
  const service = stickerInstallationOf(order);
  if (!service) return "";
  const { address } = service;
  return `
        <h3 style="margin:24px 0 8px">Ugradnja stikera</h3>
        <table style="font-size:14px">${row("Mesto", service.placeLabel)}${row("Adresa ugradnje", address.sameAsDelivery ? `Ista kao adresa za dostavu: ${addressLine(address)}` : addressLine(address))}${row("Broj dolazaka", String(service.visits))}${row("Naknada", formatRSD(service.amount))}${service.travelByAgreement ? row("Putni troškovi", "Po dogovoru, nisu u zbiru") : ""}</table>`;
}

function totalHtml(order) {
  const summary = priceSummary(order);
  return `
        <div style="border-top:2px solid #1d3133;padding-top:12px;margin-top:20px">
          ${summary.rows.length ? `<table style="font-size:14px">${summary.rows.map((r) => row(r.label, formatRSD(r.amount))).join("")}</table>` : ""}
          <p style="font-size:16px;margin:8px 0"><strong>${escapeHtml(`${summary.totalLabel}: ${formatRSD(summary.total)}`)}</strong>${summary.totalSuffix ? ` ${escapeHtml(summary.totalSuffix)}` : ""}</p>
          ${summary.travelNote ? `<p style="font-size:14px;color:#5b6b6b;margin:8px 0">${escapeHtml(summary.travelNote)}</p>` : ""}
        </div>`;
}

export function sendOrderEmail(order) {
  return send(orderEmail(order));
}

export function orderEmail(order) {
  const c = order.customer;
  const items = itemsHtml(order);

  return {
    replyTo: c.email,
    subject: `Nova porudžbina ${order.id}`,
    html: `
      <div style="font-family:Arial,sans-serif;color:#1d3133;max-width:640px">
        <h2 style="margin:0 0 12px">Nova porudžbina ${escapeHtml(order.id)}</h2>
        <table style="font-size:14px">
          ${row("Ime i prezime", c.ime_prezime)}${row("E-adresa", c.email)}${row("Telefon", c.telefon)}
          ${row("Adresa", c.adresa)}${row("Mesto", `${c.postanski_broj ? c.postanski_broj + " " : ""}${c.grad}`)}
          ${row("Napomena", c.napomena || "—")}
        </table>
        <h3 style="margin:24px 0 8px">Proizvodi</h3>
        ${items}${installationHtml(order)}${totalHtml(order)}
        <p style="font-size:12px;color:#5b6b6b">Cene su izračunate na serveru.</p>
      </div>`,
  };
}

/** Confirmation to the customer; replies go to the shop's inbox. */
export function sendOrderConfirmation(order) {
  return send(orderConfirmation(order));
}

export function orderConfirmation(order) {
  const c = order.customer;
  return {
    to: c.email,
    replyTo: inbox(),
    subject: `Primili smo vašu porudžbinu ${order.id}`,
    html: `
      <div style="font-family:Arial,sans-serif;color:#1d3133;max-width:640px">
        <h2 style="margin:0 0 12px">Hvala, ${escapeHtml(c.ime_prezime)}!</h2>
        <p style="font-size:15px;line-height:1.5">Primili smo vašu porudžbinu <strong>${escapeHtml(order.id)}</strong>. Javićemo vam se uskoro da potvrdimo detalje i rok izrade.</p>
        <h3 style="margin:24px 0 8px">Vaša porudžbina</h3>
        ${itemsHtml(order)}${installationHtml(order)}${totalHtml(order)}
        <table style="font-size:14px;margin-top:16px">
          ${row("Adresa za dostavu", addressLine(c))}${row("Telefon", c.telefon)}
        </table>
        <p style="font-size:14px;color:#5b6b6b;margin-top:24px">Ako želite nešto da promenite, samo odgovorite na ovaj mejl i navedite broj porudžbine.</p>
        <p style="font-size:14px;color:#5b6b6b">PLANETATAPETA, Beograd</p>
      </div>`,
  };
}

export function sendContactEmail(message) {
  return send({
    replyTo: message.email,
    subject: `Upit sa sajta: ${message.ime} ${message.prezime}`,
    html: `
      <div style="font-family:Arial,sans-serif;color:#1d3133;max-width:640px">
        <h2 style="margin:0 0 12px">Poruka sa kontakt forme</h2>
        <table style="font-size:14px">${row("Ime i prezime", `${message.ime} ${message.prezime}`)}${row("E-adresa", message.email)}${row("Telefon", message.telefon)}</table>
        <p style="white-space:pre-wrap;font-size:15px;border-top:1px solid #ddd;padding-top:12px">${escapeHtml(message.poruka)}</p>
      </div>`,
  });
}
