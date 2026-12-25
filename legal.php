<?php
// Pages legales publiques : legal.php?p=mentions | cgu | confidentialite | cookies. Aucune connexion, aucune base de donnees.
declare(strict_types=1);
require __DIR__ . '/inc/bootstrap.php';
require __DIR__ . '/inc/legal.php';

$page = $_GET['p'] ?? 'mentions';
if (!is_string($page) || !isset(K_LEGAL_PAGES[$page])) {
    public_page('Page introuvable', '<p>Cette page n\'existe pas. Utilise les liens en bas de page.</p>', 404);
}

$discord = legal('publisher_discord') !== '' ? '<a href="' . h(legal('publisher_discord')) . '" rel="noopener noreferrer">son profil Discord</a>' : 'son profil Discord (non communiqué)';
$emailValue = filter_var(legal('contact_email'), FILTER_VALIDATE_EMAIL) ? legal('contact_email') : '';
$email = $emailValue !== '' ? '<a href="mailto:' . h($emailValue) . '">' . h($emailValue) . '</a>' : '';
$unknown = '<em>non communiqué pour le moment</em>';
$or = static fn(string $value) => $value !== '' ? h($value) : $unknown;
$contact = '<a href="contact.php">formulaire de contact</a>';
$report = '<a href="contact.php?type=signalement">formulaire de signalement</a>';
$privacy = '<a href="legal.php?p=confidentialite">politique de confidentialité</a>';

ob_start();
echo '<p class="sub">Dernière mise à jour : ' . K_LEGAL_UPDATED . '</p>';

if ($page === 'mentions'): ?>
<h2>Éditeur</h2>
<p>Le site « Kernel Dashboard » et le bot Discord « Kernel » sont édités par la personne ci-dessous.</p>
<ul>
<li>Éditeur et directeur de la publication : <?= $or(legal('publisher_name')) ?>.</li>
<li>Adresse : <?= $or(legal('publisher_address')) ?>.</li>
<li>Contact : <?= $contact ?><?= $email !== '' ? ', ou ' . $email : '' ?>.</li>
</ul>
<h2>Hébergeur du site</h2>
<ul>
<li><?= $or(legal('site_host')) ?></li>
</ul>

<h2>Hébergeur du bot</h2>
<ul>
<li><?= $or(legal('bot_host')) ?></li>
</ul>

<h2>Droit de réponse</h2>
<p>Une personne nommée ou désignée sur ce site peut demander un droit de réponse avec le <?= $contact ?>, dans les trois mois suivant la publication. Elle peut aussi s'adresser à l'hébergeur du site, qui transmettra.</p>

<h2>Autorités et utilisateurs : point de contact</h2>
<p>Le <?= $contact ?> est le point de contact unique des utilisateurs et des autorités (articles 11 et 12 du <a href="https://eur-lex.europa.eu/eli/reg/2022/2065/oj/fra" rel="noopener noreferrer">règlement européen 2022/2065 sur les services numériques</a>). Langue : français. Une personne lit les messages, pas un robot.</p>

<h2>Marques</h2>
<p>Discord est une marque de son propriétaire. Kernel est un projet indépendant, ni créé, ni approuvé, ni financé par Discord.</p>

<?php elseif ($page === 'cgu'): ?>
<div class="card short"><h2>En bref</h2><ul>
<li>Kernel est gratuit. Rien n'est à vendre.</li>
<li>Il faut respecter la loi, les règles de Discord et celles du serveur où tu es.</li>
<li>En cas d'abus, l'accès au bot peut être retiré. Tu peux contester.</li>
<li>Tu peux récupérer ou supprimer tes données quand tu veux.</li>
</ul></div>

<h2>1. Le service</h2>
<p>Kernel est un bot Discord (modération, niveaux, tickets, confessions, vocaux temporaires, etc.) avec un tableau de bord sur ce site. En utilisant le bot ou le site, tu acceptes ces conditions.</p>

<h2>2. Gratuité</h2>
<p>Tout est gratuit. La « version Pro » est un ensemble de fonctions que l'éditeur active gratuitement sur certains serveurs : elle ne s'achète pas. Il n'y a ni paiement, ni abonnement, ni publicité. C'est pourquoi ce site n'a pas de conditions générales de vente. Les pièces du bot sont un jeu : elles n'ont aucune valeur en argent.</p>

<h2>3. Qui peut l'utiliser</h2>
<p>Il faut un compte Discord valable, donc avoir au moins 13 ans, ou l'âge minimum de ton pays s'il est plus élevé (<a href="https://discord.com/terms" rel="noopener noreferrer">conditions de Discord</a>). Si tu as moins de 15 ans, parles-en à un parent avant de t'en servir.</p>

<h2>4. Ce qui est interdit</h2>
<ul>
<li>Publier avec le bot un contenu illégal : haine, menaces, harcèlement, exploitation de mineurs, apologie du terrorisme, arnaque, vie privée d'autrui, contrefaçon.</li>
<li>Se servir des confessions anonymes pour viser ou humilier quelqu'un.</li>
<li>Contourner une sanction ou une limite, attaquer ou surcharger le bot ou le site, accéder aux données des autres.</li>
<li>Enfreindre les <a href="https://discord.com/guidelines" rel="noopener noreferrer">règles de la communauté Discord</a>.</li>
</ul>

<h2>5. Tes contenus</h2>
<p>Tu restes responsable de ce que tu écris, et propriétaire de tes textes. Tu autorises seulement le bot à les afficher là où tu l'as demandé. Une confession est anonyme pour les autres membres, mais le bot garde ton identifiant avec elle : le propriétaire du serveur peut le voir si elle est signalée.</p>

<h2>6. Modération</h2>
<p>Deux niveaux existent :</p>
<ul>
<li><b>Chaque serveur</b> a ses règles et ses modérateurs. Ils décident des avertissements, mutes, expulsions et bannissements. Ils peuvent activer des réactions automatiques du bot : filtre de mots et de liens, anti-spam, anti-raid, sanctions par paliers. Pour contester, adresse-toi à l'équipe du serveur.</li>
<li><b>L'éditeur du bot</b> peut, après examen par une personne, faire quitter le bot d'un serveur, refuser son retour, ou exclure un compte de toutes les fonctions du bot. Il le fait en cas de contenu illégal, d'abus ou de non-respect de ces conditions, en tenant compte de la gravité, de la répétition et des droits de chacun.</li>
</ul>
<p>Quand l'éditeur prend une telle décision, la personne concernée reçoit la raison et la façon de contester. Pour contester : <?= $contact ?>. La contestation est relue par une personne. Tu peux aussi saisir la justice.</p>

<h2>7. Signaler un contenu</h2>
<p>Toute personne, même sans compte, peut signaler un contenu illégal avec le <?= $report ?>. Un code de suivi permet de voir la réception et la décision motivée. Les signalements abusifs et répétés peuvent ne plus être traités. En cas de danger immédiat, appelle d'abord les secours : 17 ou 112. Les contenus illégaux peuvent aussi être signalés sur <a href="https://www.internet-signalement.gouv.fr/" rel="noopener noreferrer">PHAROS</a>.</p>

<h2>8. Disponibilité</h2>
<p>Kernel est un projet bénévole. Il peut s'arrêter, changer ou perdre des données, sans garantie de disponibilité. Garde une copie de ce qui compte pour toi. Rien ici ne retire les droits que la loi te garantit.</p>

<h2>9. Arrêter</h2>
<p>Tu peux arrêter à tout moment. Un administrateur peut retirer le bot de son serveur : les données du serveur sont supprimées 30 jours après. Pour tes propres données, voir la <?= $privacy ?>.</p>

<h2>10. Changements</h2>
<p>La date en haut de page indique la dernière version. Un changement important est annoncé sur ce site avant d'entrer en vigueur.</p>

<h2>11. Droit applicable</h2>
<p>Le droit français s'applique, sans te priver de la protection prévue par les lois obligatoires de ton pays de résidence.</p>

<?php elseif ($page === 'confidentialite'): ?>
<div class="card short"><h2>En bref</h2><ul>
<li>Le bot garde ton identifiant Discord et ce que tu fais avec lui, serveur par serveur.</li>
<li>Il ne garde pas tes messages ordinaires. Il ne vend rien et ne fait pas de publicité.</li>
<li>Écris <code>k!donnees</code> au bot, ou ouvre « Mes données » sur le site, pour tout exporter ou supprimer.</li>
</ul></div>

<h2>1. Responsable</h2>
<p>Le responsable du traitement est l'éditeur (<?= $or(legal('publisher_name')) ?>), joignable sur <?= $discord ?> ou par le <?= $contact ?><?= $email !== '' ? ' ou à ' . $email : '' ?>. Il n'y a pas de délégué à la protection des données. L'équipe de chaque serveur Discord décide de ses propres règles et sanctions : elle est ton premier contact pour celles-ci.</p>

<h2>2. Données, raisons et durées</h2>
<div class="scroll"><table class="stack"><thead><tr><th>Données</th><th>Pourquoi</th><th>Base légale</th><th>Durée</th></tr></thead><tbody>
<?php
$rows = [
    ['Nombre de messages, temps en vocal, XP, niveau, pièces, route', 'Statistiques, classements et jeux du serveur', 'Intérêt légitime : animer le serveur. Tu peux refuser : k!donnees refuser', 'Jusqu\'à ta demande ; 90 jours après ton départ du serveur'],
    ['Anniversaire, rappels, votes, sondages, giveaways, sauvegardes de vocal', 'Fournir la fonction que tu utilises', 'Exécution des conditions d\'utilisation', 'Rappel : jusqu\'à son envoi. Sondage : jusqu\'à sa fermeture. Giveaways terminés : les 25 derniers. Votes : les 300 dernières suggestions. Le reste : 90 jours après ton départ'],
    ['Confessions et réponses anonymes, avec ton identifiant', 'Les publier et traiter les signalements', 'Exécution des conditions d\'utilisation et intérêt légitime : protéger les membres', '60 jours'],
    ['Avertissements et sanctions : raison, date, modérateur', 'Sécurité du serveur', 'Intérêt légitime : prévenir les abus', '3 ans au plus. Mots interdits écrits : 30 jours'],
    ['Changements de réglages faits par le staff', 'Savoir qui a modifié quoi', 'Intérêt légitime : sécurité', '1 an, 200 au plus par serveur'],
    ['Tickets ouverts, rôles temporaires, vocaux ouverts', 'Faire marcher la fonction', 'Exécution des conditions d\'utilisation', 'Jusqu\'à la fermeture ou la fin'],
    ['Exclusion du bot : identifiant, raison, date', 'Empêcher les abus répétés', 'Intérêt légitime : sécurité', 'Tant que l\'exclusion est en vigueur'],
    ['Site : identifiant, pseudo, avatar, session', 'Te connecter au tableau de bord', 'Exécution des conditions d\'utilisation', 'Session : ' . (int) (session_ttl() / 3600) . ' heures. Code de connexion : 5 minutes'],
    ['Site : serveurs que tu gères, noms des membres les plus actifs et 25 dernières sanctions de ces serveurs', 'Afficher le tableau de bord aux gérants', 'Intérêt légitime : gérer le serveur', 'Remplacé à chaque mise à jour, supprimé quand le bot quitte le serveur'],
    ['Site : demandes envoyées au bot', 'Les appliquer et en montrer le résultat', 'Exécution des conditions d\'utilisation', '7 jours'],
    ['Empreinte de ton adresse IP (jamais l\'adresse en clair dans notre base)', 'Bloquer les essais de code et l\'abus des formulaires', 'Intérêt légitime : sécurité', 'Connexion ratée : 10 minutes. Formulaire : 24 heures'],
    ['Messages de contact et signalements : nom, e-mail, texte', 'Te répondre et traiter le signalement', 'Contact : intérêt légitime. Signalement : obligation légale', '12 mois après la réponse, 24 mois au plus'],
];
foreach ($rows as $r) {
    echo '<tr><td class="full" data-label="Données">' . h($r[0]) . '</td><td data-label="Pourquoi">' . h($r[1]) . '</td><td data-label="Base légale">' . h($r[2]) . '</td><td data-label="Durée">' . h($r[3]) . '</td></tr>';
}
?>
</tbody></table></div>
<p>Les données expirées sont effacées par un nettoyage régulier : l'effacement réel peut arriver un peu après la durée indiquée.</p>
<p>Le contenu des messages est lu sur le moment pour les commandes, l'anti-spam et les filtres. Il n'est pas enregistré, sauf ce que tu confies à une fonction (rappel, confession, etc.). Selon les réglages du serveur, le bot peut recopier des messages dans un salon Discord : journal des messages supprimés, meilleurs messages, transcription d'un ticket, relais entre serveurs. Ces copies sont chez Discord, gérées par le serveur.</p>
<p>Ces données viennent de Discord et de ton utilisation du bot. Elles sont nécessaires aux fonctions que tu utilises ; sans elles, ces fonctions ne marchent pas. Pour les alertes Twitch et YouTube, le bot utilise le nom public de la chaîne choisie par le serveur.</p>

<h2>3. Qui les voit</h2>
<ul>
<li>Les membres du serveur : classements, niveaux, anniversaires.</li>
<li>L'équipe du serveur : sanctions, journal, tickets, et statistiques sur le site.</li>
<li>L'éditeur du bot : il administre le bot et ses fichiers. Le tableau de bord lui montre la liste des serveurs, pas leur contenu.</li>
<li>Discord, qui fait marcher le service où le bot est installé : <a href="https://discord.com/privacy" rel="noopener noreferrer">sa politique</a>.</li>
<li>Les hébergeurs du site et du bot, nommés dans les <a href="legal.php?p=mentions">mentions légales</a>. Ils peuvent tenir leurs propres journaux techniques, avec les adresses IP.</li>
</ul>
<p>Aucune donnée n'est vendue, louée, ni transmise à des publicitaires ou à des courtiers en données. Elles ne servent pas à établir un profil publicitaire ni à entraîner une intelligence artificielle.</p>

<h2>4. Où sont les données</h2>
<ul>
<li>Pays des serveurs du site : <?= $or(legal('site_server_country')) ?>.</li>
<li>Pays où tourne le bot : <?= $or(legal('bot_host_country')) ?>.</li>
<li>Après une suppression, une copie peut rester un temps dans les sauvegardes des hébergeurs.</li>
<li>Discord est une entreprise américaine : ses garanties sont dans sa politique. Les avatars du tableau de bord sont chargés depuis Discord, qui reçoit alors ton adresse IP. Les pages légales et de contact ne chargent rien de Discord.</li>
</ul>

<h2>5. Tes droits</h2>
<p>Tu peux demander l'accès, la copie, la correction, la suppression, la limitation, et t'opposer à un traitement.</p>
<ul>
<li><b>Tout de suite, sans nous écrire</b> : <code>k!donnees exporter</code>, <code>k!donnees supprimer</code> ou <code>k!donnees refuser</code>, en message privé au bot. Ou l'onglet « Mes données » du <a href="./">tableau de bord</a>.</li>
<li><b>Pour le reste</b> (correction, retrait d'une sanction, compte Discord perdu) : <?= $contact ?>. Réponse en un mois au plus. Ce délai peut être prolongé de deux mois si la demande est complexe : tu en es alors prévenu.</li>
</ul>
<p>La suppression ne retire pas : les sanctions, l'exclusion du bot, les signalements en cours, ni les messages déjà publiés sur Discord. Tu peux demander leur retrait à l'équipe du serveur ou à l'éditeur, qui examine ta demande.</p>
<p>Si la réponse ne te convient pas, tu peux <a href="https://www.cnil.fr/fr/adresser-une-plainte" rel="noopener noreferrer">adresser une plainte à la CNIL</a> : Service des plaintes, 3 place de Fontenoy, 75007 Paris.</p>

<h2>6. Sanctions automatiques</h2>
<p>Si le serveur l'a activé, le bot peut supprimer un message, avertir, rendre muet ou expulser sans intervention humaine : spam, mots interdits, arrivée massive de comptes, nombre d'avertissements atteint. Tu peux demander à l'équipe du serveur qu'une personne réexamine la décision.</p>

<h2>7. Mineurs</h2>
<p>Le bot suit l'âge minimum de Discord (13 ans, ou plus selon le pays) et ne s'adresse pas aux plus jeunes. Un parent peut demander la suppression des données de son enfant avec le <?= $contact ?>.</p>

<h2>8. Sécurité</h2>
<p>Connexion chiffrée (HTTPS), codes à usage unique, échanges signés entre le bot et le site, accès limités et revérifiés, données séparées par serveur. En cas de fuite présentant un risque, la CNIL est prévenue sous 72 heures, et les personnes concernées le sont si le risque est élevé.</p>

<h2>9. Changements</h2>
<p>La date en haut de page change à chaque modification. Un changement important est annoncé sur ce site avant d'entrer en vigueur.</p>

<?php else: ?>
<p>Ce site n'utilise <b>aucun cookie publicitaire, de mesure d'audience ou de réseau social</b>. Il utilise seulement ceux qu'il faut pour se connecter et se protéger.</p>
<div class="scroll"><table class="stack"><thead><tr><th>Nom</th><th>Rôle</th><th>Durée</th></tr></thead><tbody>
<tr><td data-label="Nom"><code>ksid</code></td><td data-label="Rôle">Te garder connecté au tableau de bord. Posé seulement à la connexion.</td><td data-label="Durée"><?= (int) (session_ttl() / 3600) ?> heures, ou jusqu'à la déconnexion</td></tr>
<?php if (cfg('login_oauth', false)): ?>
<tr><td data-label="Nom"><code>kstate</code></td><td data-label="Rôle">Protéger la connexion avec Discord contre les détournements.</td><td data-label="Durée">10 minutes</td></tr>
<?php endif; ?>
<tr><td data-label="Nom"><code>__test</code></td><td data-label="Rôle">Posé par certains hébergeurs gratuits (InfinityFree), pour écarter les robots avant d'afficher le site.</td><td data-label="Durée">Fixée par l'hébergeur</td></tr>
</tbody></table></div>
<h2>Pourquoi il n'y a pas de bandeau</h2>
<p>Les cookies nécessaires à la connexion et à la sécurité ne demandent pas de consentement, <a href="https://www.cnil.fr/fr/cookies-traceurs-que-dit-la-loi" rel="noopener noreferrer">selon la CNIL</a>. Si un autre type de cookie était ajouté un jour, ton accord serait demandé avant, avec un refus aussi simple que l'acceptation.</p>
<h2>Les supprimer</h2>
<p>Clique sur « Déconnexion » pour effacer <code>ksid</code>. Tu peux aussi effacer ou bloquer les cookies dans ton navigateur : le tableau de bord ne pourra alors plus te garder connecté. Les pages légales et le contact marchent sans <code>ksid</code>.</p>
<h2>Images de Discord</h2>
<p>Dans le tableau de bord, les avatars et icônes viennent de <code>cdn.discordapp.com</code>. Discord reçoit alors ton adresse IP, comme pour toute image chargée. Voir la <?= $privacy ?>.</p>
<?php endif;

public_page(K_LEGAL_PAGES[$page], (string) ob_get_clean());
