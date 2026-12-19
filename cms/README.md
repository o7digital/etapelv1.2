# Etapel Studio

Studio éditorial : https://studio-production-f1a3.up.railway.app · Accès depuis le site : https://etapelv1-2.vercel.app/admin/

## Versions du site

Le site public propose six langues : espagnol `/`, anglais `/en/`, allemand `/de/`, italien `/it/`, français `/fr/` et portugais du Brésil `/pt/`. Les cinq traductions couvrent les pages, les familles et les fiches produit, les formulaires et Olivia. Le sélecteur conserve la page, les filtres, les paramètres et les ancres correspondantes. Les identifiants de produits et de familles restent communs ; les sections principales ont des adresses traduites. Les anciens liens de familles restent accessibles sans entrer dans le sitemap.

Après les corrections du CMS, `cms/localize.mjs` génère les cinq traductions directement depuis le HTML espagnol publié. Les routes anglaises réutilisent les composants espagnols : les sections, photos, documents, formulaires, produits et caractéristiques techniques ne disposent plus de gabarits anglais abrégés. Les textes, métadonnées, descriptions d’images, messages interactifs et données structurées utilisent les catalogues versionnés dans `cms/locales/`. Les mêmes photographies, documents et styles sont réutilisés. Les canoniques et les liens `hreflang` relient les six versions sur `www.etapel.com`. Le Studio permet d’éditer et de valider les six langues. Les catalogues versionnés fournissent les textes initiaux des cinq langues traduites ; les valeurs enregistrées dans Directus prennent ensuite le relais. Les aperçus et les champs SEO sont disponibles pour chaque langue, avec des clés stables même après une correction du texte espagnol.

Pour traduire de nouveaux textes après une évolution du code ou une correction espagnole dans le CMS :

```sh
ETAPEL_SKIP_LOCALES=1 npm run build
npm run translations:generate
npm run build
```

Le premier build doit recevoir les variables CMS habituelles pour utiliser les contenus courants. La génération exige `OPENAI_API_KEY` dans l’environnement et utilise par défaut `gpt-5.4-mini` avec des sorties structurées et `store: false`. Elle ne transmet que les textes publics et reprend les traductions manquantes sans écraser celles déjà revues. Ne jamais enregistrer cette clé dans Git ou dans une commande. La clé n’est pas nécessaire sur Vercel : les visites et les builds ordinaires n’appellent aucun service de traduction. Un texte espagnol sans traduction bloque désormais le build et conserve la version précédente en ligne. Après une correction espagnole, régénérer les traductions avant de publier. Les cinq catalogues sont indexés par le texte espagnol courant, y compris les contenus CMS. Les anciennes entrées anglaises restent disponibles pour les références existantes. Une ancienne valeur CMS traduite ne remplace pas une correction espagnole : son original doit encore correspondre, ou sa validation éditoriale doit porter l’empreinte de la page espagnole courante.

Pour voir les traductions localement, utiliser `npm run preview` après le build : les cinq langues sont produites au post-traitement, pas par le serveur Astro de développement.

Le projet Railway **etapel-cms** est entièrement indépendant de Nathalie : sa propre instance Directus 12.6.1, PostgreSQL 18, son volume de médias, son service Studio, ses comptes et ses jetons. Les identifiants non sensibles figurent dans `deployment.json`. L'interface adopte une direction plus vive : titres Manrope en gras, bleu électrique, orange Etapel, repères colorés et photographies techniques en action. La police et les visuels sont servis localement. Le tableau de bord propose des accès directs au catalogue, aux pages et aux médias, ainsi qu’un bouton de publication synchronisé avec celui de l’en-tête. Les données et les accès restent entièrement séparés. Le site vitrine reste sur Vercel ; la boutique `etapel-tienda` n'est pas modifiée.

## Contrôle de parité avant publication

Chaque build complet compare toutes les pages canoniques espagnoles avec les cinq traductions. Le contrôle porte sur la structure des sections, les photos et leurs variantes mobiles, les PDF et autres liens, les champs des formulaires, les valeurs des filtres et les chiffres, y compris les données techniques. Les adresses du sélecteur de langue et du service SATA officiel sont normalisées pour comparer leurs destinations fonctionnelles. Les mots-clés SEO restent propres à chaque langue.

`npm run translations:check` relance ce contrôle sur `dist/` ; `npm run translations:check -- https://www.etapel.com` vérifie les mêmes pages servies en production. Le rapport détaillé se trouve dans `.cms/language-parity.json`. Un écart ou une traduction absente empêche la publication. Les changements des gabarits réutilisent automatiquement la même structure dans les six langues.

## Accès

Compte propriétaire initial : `olivier.steineur@icloud.com`. Le mot de passe aléatoire est conservé dans **Railway → etapel-cms → production → directus → Variables → ADMIN_PASSWORD**. Ne pas le copier dans Git. Modifier le mot de passe du compte dans Directus après récupération ; la variable de bootstrap ne reflète plus le mot de passe courant après sa modification. Le serveur SMTP de récupération de mot de passe n'est pas configuré. L'administration technique Directus est sur https://directus-production-dd39.up.railway.app/admin/.

Le rôle `Etapel content editor` est préparé pour les comptes éditoriaux. L'identité `Etapel website build` n'a que la lecture sur les cinq collections et leurs fichiers. Le propriétaire initial est administrateur. Créer les comptes de l'équipe avec leurs vraies adresses avant de partager un accès permanent.

## Éditer et publier

- **Inicio, Nosotros, CEDETEC, Soporte técnico, Contacto, Privacidad, Políticas de Etapel** : la vue visuelle affiche la vraie page avec ses textes, photos et styles. Cliquer sur un texte pour écrire sur la page ou dans le panneau latéral ; sélectionner une photo, y compris un fond, pour importer une image ou choisir dans la bibliothèque. Les formats ordinateur, tablette et mobile, le plein écran et la vue sans édition permettent de vérifier le résultat. **Contenido** localise les textes et photos ; **Textos y SEO** donne accès aux titres, descriptions et mots-clés ainsi qu’à la comparaison des traductions avec l’espagnol. Le sélecteur propose Español, English, Deutsch, Italiano, Français et Português. Les mots-clés enregistrés mettent à jour la balise HTML et le bloc visible du pied de page.
- **Productos** : 248 fiches, création, édition, brouillons et archivage, descriptions espagnoles/anglaises, marque, famille, photos, galerie, points forts, caractéristiques, variantes, blocs et documents. Les adresses existantes sont conservées.
- **Familias de producto** : les 11 familles initiales, descriptions, photographie, ordre et spécialités. Les familles liées aux anciens liens et celles qui contiennent des produits publiés restent protégées contre l'archivage.
- **Páginas del catálogo** : textes des pages de familles en espagnol et en anglais.
- **Marcas** : les 25 marques du bandeau, ajout, libellé, ordre et archivage. Les styles propres aux marques existantes sont conservés.
- **Biblioteca de imágenes** : 356 emplacements, photos des sections et galeries produits. Changer une photo met à jour tous ses usages. L'upload d'une nouvelle image l'ajoute à la bibliothèque ; elle peut ensuite être choisie dans une fiche. JPG, PNG, WebP, AVIF, 25 Mo maximum. La bibliothèque inclut les variantes mobiles du diaporama et les photographies de fond.
- **Navegación y pie** : libellés partagés des menus et pieds de page. La logique des formulaires, d'Olivia, les liens système et le filtrage catalogue restent dans le code.

**Guardar** enregistre dans Directus. **Publicar sitio** déclenche le Deploy Hook Vercel de `dev2`, désormais branche de production de ce projet. Le Studio vérifie l'empreinte du contenu servi pour confirmer sa publication ; l'acceptation du hook ne signifie pas que le build est terminé. Si le CMS, un média ou le build échoue, le site précédent reste disponible. La durée habituelle dépend de la file Vercel et du volume de médias. `main` n'est pas modifié. L'ancienne variable Olivia Preview spécifique à `dev` a été conservée avec une portée Preview générale pour permettre cette configuration ; la variable Production n'a pas changé.

L’espagnol est la source éditoriale des pages. Choisir la destination dans **Traducir a** : anglais, allemand, italien, français ou portugais du Brésil. **Guardar y traducir** enregistre l’espagnol puis prépare un brouillon dans la langue choisie ; **Traducir** prépare aussi une proposition sans modifier l’original. Le Studio affiche les passages espagnols correspondants à côté des traductions. **Validar y guardar** enregistre la version relue dans cette seule langue ; **Publicar sitio** la met ensuite en ligne. Les brouillons ne remplacent jamais les traductions publiées. La structure de chaque version reste conservée : le rapprochement des blocs est sémantique, pas fondé sur leur ordre. Un texte traduit sans équivalent espagnol est conservé. Si la source espagnole change, il faut régénérer une proposition avant de la valider. Les fiches publiques des cinq traductions reprennent désormais toutes les données espagnoles ; les anciens champs anglais du CMS restent conservés. L'archivage/brouillon d'un texte ou d'une photo rétablit sa valeur intégrée ; un produit ou une famille non publié est exclu du prochain build. Les textes ne peuvent pas injecter de HTML. Les médias sont copiés sur Vercel à la publication, sans exposer de jeton au navigateur.

L’éditeur visuel conserve les changements en mémoire jusqu’à **Guardar**. Une photo sélectionnée dans la bibliothèque réutilise son fichier Directus ; une image d’origine du dépôt est importée dans Directus avant son affectation. La page et ses photos restent inchangées en ligne jusqu’à **Publicar sitio**. La proposition dans la langue sélectionnée est visible dans l’aperçu, et le panneau du texte sélectionné affiche son original espagnol lorsqu’il est disponible. **Validar** conserve l’étape de validation explicite.

## Fonctionnement technique

`npm run build` exécute `cms/prepare.mjs`, Astro puis `cms/finalize.mjs`. Un instantané privé est lu au build ; `cmsCollection` raccorde les fiches structurées. Les clés des textes proviennent de la page, du type d'élément et du texte source original : une modification dans Directus ne change pas sa clé. Le post-traitement conserve les éléments inline et les scripts, puis applique les textes et images publiés. Les menus et pieds de page utilisent des clés partagées par langue. Les fiches et filtres de produit proviennent des collections structurées, pas du remplacement de texte.

Le même build produit des gabarits JSON dans `dist/_studio/pages/` pour les six langues, annotés avec les clés originales des textes et photos. Ces annotations ne sont pas ajoutées au HTML public. `/api/preview` exige une session Studio et sert le gabarit du site configuré dans une iframe de même origine, sans scripts, formulaires actifs ni suivi Analytics. Le parent Studio applique les valeurs courantes ou les brouillons anglais et gère l’édition. Les clés restent stables après publication d’un texte modifié. Après une modification du gabarit, déployer Vercel avant le Studio Railway. Le conteneur Studio installe sa dépendance `parse5` depuis son propre lockfile.

La carte initiale est exportée depuis le HTML réellement produit et le catalogue du dépôt. Pour ajouter des textes après un changement de code : build avec les contenus CMS courants, `node cms/export.mjs`, puis lancer le bootstrap avec les variables du **seul projet Etapel**. Le bootstrap ajoute les éléments manquants sans écraser les contenus existants. Ne pas le relancer après une suppression volontaire : préférer l'archivage. `.cms/` est ignoré par Git.

Variables Vercel Production : `DIRECTUS_URL`, `DIRECTUS_READ_TOKEN`, `PUBLIC_STUDIO_URL`. Variables Studio : `DIRECTUS_URL`, `STUDIO_SESSION_SECRET`, `STUDIO_ORIGIN`, `STUDIO_SITE_URL`, `VERCEL_DEPLOY_HOOK`, `PORT`, `OPENAI_API_KEY`, `TRANSLATION_MODEL`. Les sessions sont chiffrées dans un cookie HttpOnly, Secure, SameSite Strict ; les mutations exigent l'origine configurée et les permissions Directus de l'utilisateur. Les révisions empêchent d'écraser une fiche modifiée depuis son chargement. Aucun jeton administrateur de service n'est utilisé par le Studio.

Le tableau de bord compare le contenu courant à l’empreinte du site pour signaler les changements à publier. Produits : recherche, filtres par famille et état, pagination de 25 fiches ; médias : recherche et pagination de 24 images. L’éditeur demande confirmation avant de fermer une fiche modifiée sans l’enregistrer.

Pour ajouter les nouveaux textes et médias après un changement de code, générer le seed depuis un build avec les contenus CMS courants puis utiliser le script additif :

```sh
node cms/export.mjs
railway variables --service directus --json | node cms/sync-content.mjs
railway variables --service directus --json | node cms/sync-content.mjs --apply
```

Le premier passage est une simulation. Le script ne crée que les textes et médias manquants, sans modifier les contenus existants, les comptes, les permissions ou les jetons. Ne pas l’utiliser pour recréer une suppression volontaire.

Le hook exige un dernier commit vérifié par GitHub quand la politique Vercel l'impose. Conserver cette protection. Les publications de code doivent être signées ou utiliser `createCommitOnBranch` avec contrôle du commit parent.

## Exploitation

Railway contient deux volumes persistants : PostgreSQL et `/directus/uploads`. Conserver base et médias ensemble lors d'une restauration. Une sauvegarde externe et un exercice de restauration restent à organiser ; les volumes persistants seuls ne sont pas une sauvegarde. Les secrets restent dans les plateformes d'hébergement. La première connexion technique Directus peut demander au propriétaire de déclarer son projet ; aucune acceptation de conditions n'est automatisée.

Vérifications : `npm test`, `npm run build`, puis les parcours Studio et la publication en navigateur. Déploiement Studio : `railway up --service studio --detach`, depuis le projet lié indiqué dans `deployment.json`. La variable `RAILWAY_DOCKERFILE_PATH` fixe le Dockerfile ; `.railwayignore` limite l'archive aux sources utiles au Studio. Vérifier `/health` après chaque déploiement. Site : `vercel --prod --yes` dans ce checkout lié au projet Vercel existant.

Sur `dev`, utiliser un déploiement Vercel Preview (`vercel --yes`, ou `vercel deploy --prebuilt` après `vercel build`), sans `--prod`. Le domaine SEO de référence reste `https://www.etapel.com` pour les canoniques, les variantes ES/EN et les données structurées. `cms/finalize.mjs` synchronise les métadonnées sociales avec les textes publiés du CMS et génère `/sitemap.xml` depuis les seules pages canoniques effectivement construites ; les anciennes URL de familles et `/admin` en sont exclus. Les aperçus protégés Vercel restent réservés à la validation.

Références API : [authentification Directus](https://directus.com/docs/api/authentication), [contenus Directus](https://directus.com/docs/api/items), [fichiers Directus](https://directus.com/docs/api/files), [Deploy Hooks Vercel](https://vercel.com/docs/deploy-hooks).

Le choix d’une photographie reste dans le formulaire : vérifier son aperçu puis enregistrer la fiche pour conserver le remplacement.

Les fiches produit et famille proposent **Subir foto de portada** directement dans le formulaire. Les produits disposent aussi de **Subir fotos a la galería** : plusieurs fichiers peuvent être importés en une fois, avec leurs aperçus et leur sélection conservée jusqu’à **Guardar cambios**. Les autres champs saisis restent en place. La **Biblioteca de imágenes** accepte la sélection multiple et le glisser-déposer ; elle indique les fichiers réussis et les erreurs sans perdre les imports déjà terminés. Formats : JPG, PNG, WebP et AVIF, jusqu’à 25 Mo par photo. Les nouveaux fichiers sont disponibles dans la bibliothèque ; leur affectation à une fiche demande un enregistrement, puis **Publicar sitio** met les changements en ligne.

Au premier montage du volume de médias Railway, son répertoire doit appartenir à l’utilisateur Directus `node` (UID/GID 1000). L’instance Etapel a été configurée ainsi ; conserver cette propriété lors d’une restauration. Le service Directus continue de fonctionner sans droits root.

## Traduction des pages et validation

`cms/translations.mjs` utilise l’API Responses OpenAI avec le modèle `gpt-5.4-mini`, une sortie JSON stricte et `store: false`. Seuls les textes éditoriaux nécessaires sont transmis. Les noms de marques, chiffres, adresses et liens sont protégés et vérifiés avant tout enregistrement. La clé reste sur le service Railway Studio, jamais dans le navigateur, Git ou Vercel. Les appels ont lieu lors de l’enregistrement espagnol ou à la demande, pas pendant les visites du site.

Le champ JSON `etapel_texts.translation` contient la proposition, les références des originaux, l’empreinte espagnole et l’état de validation. `value` reste la valeur publiée jusqu’à une validation explicite. Une régénération conserve donc aussi l’anglais précédemment validé. Les écritures et validations utilisent les permissions du compte connecté et vérifient les révisions pour éviter les écrasements.

Initialisation idempotente du seul champ de revue, sans toucher aux textes existants :

```sh
railway variables --service directus --json | node cms/provision-translations.mjs
```

Une panne du fournisseur conserve l’espagnol enregistré et les versions anglaises antérieures ; le Studio permet de réessayer. Les brouillons des cinq langues de traduction sont persistants et restent accessibles après rechargement. Le tableau de bord signale les propositions en attente.

Référence : [sorties structurées OpenAI](https://developers.openai.com/api/docs/guides/structured-outputs?api-mode=responses).

## Inbox, leads et suivi commercial

Le menu **Ventas** est réservé aux administrateurs et aux comptes qui ont la politique Directus **Etapel Studio sales**. Les données restent dans les routes authentifiées du Studio. Les collections commerciales ne font partie ni du contenu à publier ni du compte de lecture du site.

- **Olivia Channel Manager** affiche les chats web Étapel et leur état. **Tomar el control** suspend les réponses automatiques dans ce chat. Sans traduction, **Enviar** transmet le texte saisi au widget. **Devolver a Olivia** réactive les réponses automatiques. Fermer le panneau laisse la conversation en mode manuel. Le conseiller doit rendre la main lorsqu’il a terminé. La liste et le fil ouvert s’actualisent toutes les cinq secondes lorsque l’onglet est visible.
- **Traducir chat** traduit dans la langue de lecture choisie (espagnol par défaut) les messages du visiteur, d’Olivia et des conseillers, y compris les nouveaux messages. **Ver original** affiche le texte source. Le sélecteur de gauche définit la langue de réponse, détectée dans les messages du visiteur indépendamment de la langue du site. Après la prise en main, **Traducir respuesta** prépare un aperçu. Seule la confirmation d’envoi transmet ce texte. Le service utilise les paramètres de traduction du Studio et envoie au fournisseur les textes à traduire avec stockage désactivé. Il masque les e-mails, liens et numéros reconnus. Les traductions de l’historique sont réutilisées en mémoire pendant 15 minutes. Aucune traduction de lecture ne modifie le fil d’origine.
- **Inbox** réunit les conversations du Channel Manager et les demandes des formulaires. **Abrir chat** ouvre le fil correspondant depuis Inbox ou la fiche Leads / CRM sans quitter la fiche. Le bouton **Olivia completa** ouvre le Channel Manager externe d’Étapel avec sa propre connexion.
- **Leads** regroupe par courriel, ou à défaut par téléphone, les demandes identifiées. Une conversation anonyme peut être suivie via **Crear lead**.
- **CRM** conserve l’étape, le responsable, les notes internes et la date du prochain contact dans `etapel_followups`. L’équipe déplace les cartes ou modifie la fiche. Aucun déploiement du site n’est nécessaire pour enregistrer. **Abrir o7 PulseCRM** ouvre la connexion de PulseCRM dans le Studio. La variable Railway `STUDIO_CRM_URL` accepte le futur lien de test HTTPS sur `crm.o7digitalgroup.com`. L’authentification PulseCRM reste indépendante. Aucune donnée de prospect n’est transférée.

### Asesores · Teams

Le mode `preview` permet à la responsable de créer des fiches de vendeurs et d’attribuer ou de réattribuer les contacts. Un vendeur peut être mis en pause sans perdre son historique. La limite est de 15 vendeurs actifs. Une fiche de vendeur ne crée aucun accès de connexion et ne déclenche ni courriel ni paiement. Une attribution CRM concerne le contact et ses conversations, sans modifier le mode IA ni l’opérateur en cours.

L’installation se fait dans le projet Railway `etapel-cms` avec `railway variables --service directus --json | TEAM_MANAGER_ID=UUID_DE_LA_RESPONSABLE node cms/provision-teams.mjs`. Le script ajoute la collection privée `etapel_advisors`, le champ optionnel `advisor_id` du suivi et la politique de gestion au compte commercial choisi. Les anciens noms saisis à la main sont conservés jusqu’à la première réattribution. Seuls les titulaires des droits de gestion et de vente voient l’annuaire dans Studio.

Le mode `STUDIO_TEAMS_MODE=trial` concerne uniquement le service Railway `studio` d’Étapel. Créer un rôle PostgreSQL dédié `etapel_teams_app` sans privilèges d’administration, appliquer `cms/studio/teams.sql` dans la base Étapel, puis fournir son URL interne au service via `STUDIO_TEAMS_DB`. Le premier démarrage confirmé enregistre un horodatage unique par entreprise. L’essai dure 15 jours consécutifs sans carte. Le rôle applicatif ne peut ni modifier ni supprimer la date. Les fiches restent consultables après expiration. Un profil de vendeur ne crée pas de compte de connexion. Les modes historiques `preview` et `active` restent réservés aux déploiements antérieurs.

Dans Studio, la page Teams se trouve sous « Asesores · Teams » et dans le CRM intégré. Les responsables peuvent affecter un contact depuis « Resumen », la fiche CRM ou Olivia. Les tranches mensuelles de `public/team-pricing.js` sont appliquées à toutes les places. Le compte de gestion est inclus.

#### Paiement Teams après l’essai

Le paiement reste désactivé sans la configuration complète. Confirmer le rattachement entre l’entreprise Pulse et le client Stripe, le traitement fiscal et la procédure de résiliation. Ne pas réutiliser le plan Pulse Team en dollars. Dans un environnement de test, vérifier les quatre prix mensuels récurrents MXN, les événements, le paiement réussi, l’échec et l’annulation. Le service de production refuse les clés de test.

- Renseigner `TEAMS_PULSE_TENANT`, `TEAMS_STRIPE_CUSTOMER`, `TEAMS_STRIPE_MODE`, `TEAMS_STRIPE_KEY` et `TEAMS_STRIPE_WEBHOOK` côté serveur uniquement. Définir `TEAMS_PRICE_99`, `TEAMS_PRICE_89`, `TEAMS_PRICE_84` et `TEAMS_PRICE_79` avec quatre prix distincts par place, en pesos. Utiliser des identifiants du même environnement.
- Le point de réception `POST /api/teams/stripe` vérifie la signature avant d’enregistrer les identifiants d’événements. Activer les événements de session Checkout, de facture et d’abonnement. Le serveur revérifie l’abonnement et sa facture auprès de Stripe à chaque contrôle après expiration. Un retour du navigateur ne donne aucun droit.
- Cette intégration locale ne modifie pas les autres abonnements ni la facturation du serveur Pulse partagé. La branche `studio-railway` exclut les déploiements Git automatiques Vercel. Publier uniquement le service Railway `studio`.


### Connexions

- Le script `cms/studio/olivia.sql` est destiné à une seule installation sur le Channel Manager. Configurer un mot de passe aléatoire pour le rôle dédié, puis enregistrer son URL dans `OLIVIA_INBOX_URL` et le certificat de l’autorité PostgreSQL dans `OLIVIA_INBOX_CA` sur Railway, service `studio`. Le rôle ne lit que la vue filtrée sur Étapel. Ne jamais placer les accès administrateur de la base dans Studio. Pour un lancement local avec Olivia, installer aussi les dépendances avec `npm ci --prefix cms/studio`.
- Pour la prise en main, appliquer une fois `cms/studio/olivia-operator.sql` après `olivia.sql` dans la base du Channel Manager. Définir un mot de passe aléatoire distinct pour `etapel_studio_operator`. Enregistrer son URL PostgreSQL TLS dans `OLIVIA_OPERATOR_URL` et les UUID Directus des conseillers Étapel autorisés dans `OLIVIA_OPERATOR_IDS`, séparés par des virgules, sur le service `studio`. Ce rôle peut consulter la vue des chats web Étapel et appeler la fonction de prise en main. Il ne reçoit aucun droit direct sur les tables de conversations et messages. Le serveur vérifie aussi les droits commerciaux à chaque action. Une liste vide désactive les commandes. Avant de retirer un conseiller, lui faire rendre la main ou reprendre les chats dans Olivia complète.
- Pour accorder les accès à un éditeur autorisé, exécuter `railway variables --service directus --json | SALES_USER_ID=UUID_DU_COMPTE_EDITEUR node cms/provision-sales.mjs` dans le projet Railway Étapel en remplaçant la valeur par l’identifiant de cet éditeur. Le script configure seulement Directus.
- Le site public transmet les formulaires directement à Formspree. Pour afficher les soumissions passées et futures, ajouter la clé HTTP API v0 de lecture du formulaire `xeewlkng` dans **Railway → etapel-cms → production → studio → FORMSPREE_READ_KEY**. Le Studio lit les pages hors spam avec un cache privé d’une minute. Olivia reste disponible sans cette clé.
- Déployer les changements de ce module uniquement sur le service `studio` de Railway. Les sources du Studio sont dans `cms/studio`.
