# Appli Android de LePtiGrp

Petite appli qui ouvre https://le-pti-grp.vercel.app en plein écran (Trusted Web Activity) et ajoute deux widgets :

- **Ma journée** (4 × 2) : météo du jour en barre, 7 jours à toucher, événements du jour choisi ;
- **Ma semaine** (4 × 1) : la barre des jours de l'accueil avec la météo.

Le contenu de LePtiGrp se met à jour tout seul. Il ne faut une nouvelle version de l'APK que pour changer les widgets.

## Liaison avec le compte
La page `/widget` (src/lib/widget.ts) envoie à l'appli un jeton, la ville, le thème et les couleurs par un lien `intent:`.
Le jeton ne permet que de lire les événements des 7 prochains jours (supabase/widget.sql).

## Logo de saison
Android ne permet pas de changer librement l'icône d'une appli : le manifeste en déclare une par saison (`activity-alias`) et
Season.java n'en laisse qu'une active. Dessins générés par `node scripts/season-logos.mjs`, dates de src/lib/season.ts.

## Construire
SDK Android 36, JDK 17 ou plus, Gradle 8.14 :

    gradle testDebugUnitTest   # dessine aussi les widgets dans app/build/widgets/
    LEPTIGRP_KEYSTORE=… LEPTIGRP_KEYSTORE_PASSWORD=… gradle assembleRelease

À chaque version livrée : augmenter `versionCode` dans app/build.gradle.
La clé de signature n'est **pas** dans le dépôt (il est public). Son empreinte est dans `public/.well-known/assetlinks.json` :
si la clé change, l'empreinte doit changer aussi, sinon une barre d'adresse apparaît.
