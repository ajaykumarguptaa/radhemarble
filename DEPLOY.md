# Website free mein live karna

Website **Cloudflare Pages** par, backend **Render** par, database **Neon** par. Domain khareedna zaroori nahi: sab kuch ek hi `https://….pages.dev` address par chalta hai, kyunki Cloudflare `/api` ki requests khud Render tak pahunchata hai.

Password aur keys sirf in websites ke form mein daaliye. Chat, GitHub ya kisi file mein nahi.

## 1. GitHub

Ek **private** repository banaiye, naam jaise `radhe-marble`, aur code usmein daaliye.

## 2. Neon (database)

1. [neon.com](https://neon.com) par account banaiye, phir **New project**. Region **Singapore** chuniye.
2. **Connect** dabaiye, **Connection pooling** band kijiye, aur connection string copy kijiye. Usmein `-pooler` nahi hona chahiye.

## 3. Pages ka address pehle tay kijiye

Cloudflare project ka naam hi address banta hai. Naam `radhe-marble` ho to address `https://radhe-marble.pages.dev` hoga. Naam pehle se liya hua ho to Cloudflare thoda alag address dega; tab step 5 dekhiye.

## 4. Render (backend)

1. Pehle [Cloudinary](https://console.cloudinary.com/settings/api-keys) mein **naya API key/secret** banaiye aur purana band kijiye.
2. [render.com](https://render.com) par GitHub se login kijiye, **New > Blueprint** dabaiye aur repository chuniye. Settings `render.yaml` se khud aa jaati hain.
3. Render ye values maangega:

| Naam | Kya daalna hai |
|---|---|
| `DATABASE_URL` | Neon ki connection string |
| `PUBLIC_WEB_URL` | `https://radhe-marble.pages.dev` |
| `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` | Cloudinary se |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | Aapka admin login. Password kam se kam 10 akshar |

4. Deploy hone ke baad service ka address note kijiye, jaise `https://radhe-marble-api.onrender.com`. Uske aage `/health` lagakar kholiye: `{"ok":true}` dikhna chahiye.
5. **Environment** mein `EDGE_SECRET` ki value copy kar lijiye. Agle step mein chahiye.

## 5. Cloudflare Pages (website)

1. Cloudflare dashboard mein **Workers & Pages** se naya **Pages** project banaiye, GitHub jodiye aur repository chuniye.
2. Build settings:

| Setting | Value |
|---|---|
| Build command | `npm run build -w @showroom/web` |
| Build output directory | `apps/web/dist` |

3. Environment variables:

| Naam | Value |
|---|---|
| `NODE_VERSION` | `24` |
| `VITE_SITE_URL` | `https://radhe-marble.pages.dev` |
| `API_ORIGIN` | Render ka address |
| `EDGE_SECRET` | Render se copy ki hui value (**Encrypt** chuniye) |

`VITE_API_URL` **mat daaliye**. Wo sirf tab chahiye jab API apne alag domain par ho.

4. Deploy kijiye. Address alag mila ho to Render mein `PUBLIC_WEB_URL` aur Pages mein `VITE_SITE_URL` badalkar dono dobara deploy kijiye. Galat address par login aur save nahi honge.

## 6. Pehli baar kholne par

1. Website ke neeche **Super admin** se login kijiye.
2. **Admin > My account** mein recovery code banaiye aur kaagaz par rakhiye.
3. Render ke Environment se `ADMIN_PASSWORD` hata dijiye. Login phir bhi chalta rahega.
4. Apne products daaliye. Naya database khaali hota hai; computer wala demo data usmein nahi aata.

## Free plan ki seema

- 15 minute koi na aaye to backend so jaata hai. Agli baar products aane mein kareeb ek minute lagta hai. Google bhi us waqt poori jaankari ke bina page dekh sakta hai.
- Neon mein 1 GB jagah hai. Render mein mahine ke 750 ghante hain, jo ek service ke liye kaafi hain.
- **Backup khud lena hai.** Bakaya aur stock ka asli hisaab shuru karne se pehle hafte mein kam se kam ek baar, aur ho sake to roz: `pg_dump "NEON KI STRING" -Fc -f backup.dump`
- Rozana dukaan ka kaam chalne lage to Render ka paid plan lijiye. Bas `render.yaml` mein `plan` badalna hota hai.

## Baad mein apna domain

Pages project mein **Custom domains** se jodiye, phir `PUBLIC_WEB_URL` (Render) aur `VITE_SITE_URL` (Pages) naye address par kar dijiye.
