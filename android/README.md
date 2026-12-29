# Appli Android de LePtiGrp

Petite appli qui ouvre https://le-pti-grp.vercel.app en plein écran (Trusted Web Activity) et ajoute cinq widgets :

- **4x3 Heure + météo + calendrier** : heure, météo du jour en barre, semaine à toucher (flèches pour en changer, bouton rond pour revenir à aujourd'hui), événements du jour choisi (liste qui défile à partir de 5), boutons événement, rappel et photo ;
- **4x3 Pense-bête** : une liste choisie dans l'appli, à cocher sur place ;
- **4x2 Météo + calendrier** : pareil que le premier, sans l'heure ;
- **4x2 Météo détaillée** : pluie, soleil, température ou vent heure par heure, sur 14 jours, pour les villes favorites de l'appli ;
- **4x1 Météo 7 jours** : la barre des jours de l'accueil avec la météo.

Le contenu de LePtiGrp se met à jour tout seul. Il ne faut une nouvelle version de l'APK que pour changer les widgets.

## Liaison avec le compte
La page `/widget` (src/lib/widget.ts) envoie à l'appli un jeton, la ville, les villes favorites, le thème et les couleurs par un lien `intent:`.
Le jeton ne permet que de lire les événements semaine par semaine et les anniversaires du calendrier, et de lire et cocher les pense-bêtes choisis (supabase/widget.sql).

## Notifs
Chrome reçoit les notifs et les confie à l'appli (`DelegationService`), qui les affiche. Les toucher ouvre l'appli grâce au filtre de liens `https` vérifié par `assetlinks.json`.
Une ancienne version installée depuis Chrome (« Ajouter à l'écran d'accueil ») garde la priorité : il faut la désinstaller.

## Une seule fenêtre
`OpenActivity.onlyOne()` ferme les anciennes fenêtres : l'icône reprend la page ouverte, un widget, une notif ou un lien la remplace. `FocusActivity` permet à Chrome de ramener la page ouverte au premier plan.

## Construire
SDK Android 36, JDK 17 ou plus, Gradle 8.14 :

    gradle testDebugUnitTest   # dessine aussi les widgets dans app/build/widgets/
    LEPTIGRP_KEYSTORE=… LEPTIGRP_KEYSTORE_PASSWORD=… gradle assembleRelease

Les aperçus de Paramètres > Widgets (`public/widgets/*.webp`, 760 px de large) viennent des images `apercu-*.png` de ces tests.

À chaque version livrée : augmenter `versionCode` dans app/build.gradle.
La clé de signature n'est **pas** dans le dépôt (il est public). Son empreinte est dans `public/.well-known/assetlinks.json` :
si la clé change, l'empreinte doit changer aussi, sinon une barre d'adresse apparaît.
