'use strict';

// Adresses des pages légales du site (kerneldash). Le site est celui du tableau de bord ; LEGAL_SITE_URL permet d'en indiquer un autre.

const siteUrl = () => (process.env.LEGAL_SITE_URL || process.env.DASHBOARD_API_URL || '').trim().replace(/\/+$/, '');

// Retourne l'adresse d'une page ('confidentialite', 'cgu', 'mentions', 'cookies', 'contact', 'signalement') ou null sans site.
function legalUrl(page) {
    const base = siteUrl();
    if (!base) return null;
    return page === 'contact' || page === 'signalement' ? `${base}/contact.php?type=${page}` : `${base}/legal.php?p=${page}`;
}

module.exports = { legalUrl };
