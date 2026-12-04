This is a [Next.js](https://nextjs.org) project bootstrapped with [`create-next-app`](https://nextjs.org/docs/app/api-reference/cli/create-next-app).

## Getting Started

First, run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

You can start editing the page by modifying `app/page.tsx`. The page auto-updates as you edit the file.

This project uses [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to automatically optimize and load [Geist](https://vercel.com/font), a new font family for Vercel.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

Pour le paiement intégré, configurer `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY` et `STRIPE_SECRET_KEY` sur le même compte Stripe et dans le même mode. Le formulaire s’affiche dans le panier avec les couleurs de La Maison Sucrée. La page hébergée par Stripe reste disponible quand la clé publiable manque ou que les modes des clés diffèrent.

Avant le déploiement des alertes, appliquer [la mise à jour PostgreSQL des notifications](prisma/sql/20261204_order_admin_notification.sql). Les alertes utilisent les adresses des comptes `ADMIN` dans `User.email` et le SMTP existant. Une modification de `User.email` change aussi l’identifiant de connexion. Laisser le webhook Stripe pointer vers `/api/webhook/stripe` et activer `checkout.session.completed` ainsi que `checkout.session.async_payment_succeeded` si des moyens de paiement différés sont proposés.

Before deploying the seasonal effects and order pause, apply [the PostgreSQL update](prisma/sql/20261113_store_settings.sql) to the target database. It adds both settings with a default of `false` and can be run again safely. The old MySQL migrations are kept for history.

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.
