<?php
// Contact, signalement de contenu et suivi, sans connexion et sans JavaScript.
//   contact.php                     message a l'editeur (question, demande sur ses donnees, contestation)
//   contact.php?type=signalement    signalement d'un contenu illegal (DSA, article 16)
//   contact.php?type=suivi          reponse, avec le code de suivi
declare(strict_types=1);
require __DIR__ . '/inc/bootstrap.php';
require __DIR__ . '/inc/storage.php';
require __DIR__ . '/inc/privacy.php';
require __DIR__ . '/inc/legal.php';

ensure_schema_v3();
$type = $_GET['type'] ?? 'contact';
$type = in_array($type, ['contact', 'signalement', 'suivi'], true) ? $type : 'contact';
$post = ($_SERVER['REQUEST_METHOD'] ?? 'GET') === 'POST';
$errors = [];
$values = ['name' => '', 'email' => '', 'reason' => '', 'location' => '', 'message' => ''];
$errorList = static fn(array $list) => $list ? '<div class="banner" role="alert"><ul><li>' . implode('</li><li>', array_map('h', $list)) . '</li></ul></div>' : '';

if ($post && !same_origin()) {
    public_page('Demande refusée', '<p>Ce formulaire doit être envoyé depuis ce site.</p>', 403);
}

if ($type === 'suivi') {
    $result = '';
    if ($post) {
        $code = $_POST['code'] ?? '';
        $code = is_string($code) ? strtoupper((string) preg_replace('/[\s-]+/', '', $code)) : '';
        if (login_blocked()) {
            $errors[] = 'Trop d\'essais. Patiente quelques minutes.';
        } else {
            $row = preg_match('/^[A-HJ-NP-Z2-9]{16}$/', $code) ? q('SELECT * FROM k_messages WHERE code_hash = ?', [hash('sha256', $code)])->fetch() : false;
            if ($row) {
                $result = '<div class="card"><h2>' . ($row['kind'] === 'report' ? 'Signalement' : 'Message') . ' n° ' . (int) $row['id'] . '</h2>'
                    . '<p>Reçu le ' . gmdate('d/m/Y', (int) $row['created_at']) . '.</p>'
                    . ($row['closed_at']
                        ? '<p><b>Réponse du ' . gmdate('d/m/Y', (int) $row['closed_at']) . '</b></p><p class="pre">' . h($row['decision']) . '</p>'
                            . '<p>Décision prise par une personne. Tu n\'es pas d\'accord ? <a href="contact.php">Écris-nous</a> en citant ce numéro. Tu peux aussi saisir la justice.</p>'
                        : '<p>Bien reçu, en cours d\'examen par une personne. Reviens avec le même code.</p>')
                    . '</div>';
            } else {
                q('INSERT INTO k_login_fail (ip_hash, at) VALUES (?, ?)', [login_ip_hash(), time()]);
                $errors[] = 'Code inconnu, ou message déjà effacé.';
            }
        }
    }
    public_page('Suivre un message', '<p>Entre le code reçu après l\'envoi de ton message ou de ton signalement.</p>' . $errorList($errors) . $result
        . '<form method="post" action="contact.php?type=suivi" class="card form"><label for="code">Code de suivi</label>'
        . '<input class="text" id="code" name="code" maxlength="24" autocomplete="off" required placeholder="ABCD-EFGH-JKMN-PQRS"><button class="btn" type="submit">Voir la réponse</button></form>',
        $errors ? 400 : 200);
}

$kind = $type === 'signalement' ? 'report' : 'contact';
if ($post) {
    purge_privacy(time());
    if (($_POST['website'] ?? '') !== '') { // champ invisible : seuls les robots le remplissent
        public_page('Message envoyé', '<p>Merci.</p>');
    }
    $problem = form_token_error($_POST['token'] ?? '');
    [$values, $errors] = check_message($kind, $_POST);
    if ($problem !== null) {
        array_unshift($errors, $problem);
    }
    if (!$errors && message_rate_limited()) {
        $errors[] = 'Trop de messages envoyés. Réessaie demain, ou passe par le profil Discord de l\'éditeur.';
    }
    if (!$errors) {
        $session = current_session();
        $code = save_message($kind, $values, $session ? (string) $session['user_id'] : null);
        public_page($kind === 'report' ? 'Signalement reçu' : 'Message reçu',
            '<div class="card"><p>C\'est bien reçu. Une personne va le lire.</p><p>Ton code de suivi :</p><p class="code">' . h($code) . '</p>'
            . '<p><b>Note-le maintenant</b> : il ne sera plus affiché. Il permet de lire la réponse sur la page <a href="contact.php?type=suivi">Suivre un message</a>.</p></div>');
    }
}

$value = static fn(string $key) => h($values[$key]);
$emailValue = filter_var(legal('contact_email'), FILTER_VALIDATE_EMAIL) ? legal('contact_email') : '';
$html = '';
if ($kind === 'report') {
    $html .= '<p>Signale ici un contenu <b>illégal</b> publié avec le bot Kernel ou sur ce site. Pour un simple non-respect des règles d\'un serveur, adresse-toi à son équipe. Pour un message Discord qui ne vient pas du bot, utilise aussi le signalement de Discord.</p>'
        . '<div class="banner">Danger immédiat ? Appelle le 17 ou le 112. Un contenu illégal se signale aussi sur <a href="https://www.internet-signalement.gouv.fr/" rel="noopener noreferrer">PHAROS</a>.</div>';
} else {
    $html .= '<p>Question, demande sur tes données personnelles, contestation d\'une décision, droit de réponse : écris ici. Pour signaler un contenu illégal, utilise le <a href="contact.php?type=signalement">formulaire de signalement</a>.</p>'
        . '<p>Autres moyens : ' . (legal('publisher_discord') !== '' ? '<a href="' . h(legal('publisher_discord')) . '" rel="noopener noreferrer">profil Discord de l\'éditeur</a>' : 'profil Discord de l\'éditeur (non communiqué)')
        . ($emailValue !== '' ? ', <a href="mailto:' . h($emailValue) . '">' . h($emailValue) . '</a>' : '') . '.</p>';
}
$html .= '<p><a href="contact.php?type=suivi">J\'ai déjà un code de suivi</a></p>' . $errorList($errors)
    . '<form method="post" action="contact.php?type=' . $type . '" class="card form"><input type="hidden" name="token" value="' . h(form_token()) . '">'
    . '<div class="trap" aria-hidden="true"><label for="website">Ne pas remplir</label><input id="website" name="website" tabindex="-1" autocomplete="off"></div>';
if ($kind === 'report') {
    $html .= '<label for="reason">Motif</label><select id="reason" name="reason" required><option value="">Choisir</option>';
    foreach (K_REPORT_REASONS as $key => $label) {
        $html .= '<option value="' . $key . '"' . ($values['reason'] === $key ? ' selected' : '') . '>' . h($label) . '</option>';
    }
    $html .= '</select><label for="location">Où se trouve le contenu ?</label>'
        . '<input class="text" id="location" name="location" maxlength="500" required value="' . $value('location') . '" placeholder="Lien du message Discord, ou serveur et salon">'
        . '<p class="sub">Sur Discord : clic droit sur le message, puis « Copier le lien du message ».</p>';
}
$html .= '<label for="message">' . ($kind === 'report' ? 'Pourquoi ce contenu est-il illégal ?' : 'Ton message') . '</label>'
    . '<textarea class="text" id="message" name="message" rows="7" minlength="20" maxlength="4000" required>' . $value('message') . '</textarea>'
    . '<label for="name">' . ($kind === 'report' ? 'Ton nom' : 'Ton nom ou pseudo (facultatif)') . '</label><input class="text" id="name" name="name" maxlength="100" autocomplete="name" value="' . $value('name') . '">'
    . '<label for="email">Ton e-mail' . ($kind === 'report' ? '' : ' (facultatif)') . '</label><input class="text" id="email" name="email" type="email" maxlength="190" autocomplete="email" value="' . $value('email') . '">';
if ($kind === 'report') {
    $html .= '<p class="sub">Nom et e-mail sont demandés par le règlement européen. Ils sont facultatifs seulement pour l\'exploitation sexuelle de mineurs. Dans ce cas, n\'envoie jamais le contenu lui-même.</p>'
        . '<label class="check"><input type="checkbox" name="good_faith" value="1" required> Je pense de bonne foi que ces informations sont exactes et complètes.</label>';
}
$html .= '<button class="btn" type="submit">Envoyer</button>'
    . '<p class="sub">Ces informations servent seulement à traiter ton message. Elles sont effacées 12 mois après la réponse. Si tu es connecté au tableau de bord, ton identifiant Discord est joint. Détails et droits : <a href="legal.php?p=confidentialite">politique de confidentialité</a>.</p></form>';
public_page($kind === 'report' ? 'Signaler un contenu' : 'Contact', $html, $errors ? 400 : 200);
