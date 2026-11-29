# Crystal Logistics interfeysi

Kirish, ish maydoni va mijoz kuzatuvi o‘zbek tilida. Sahifa `gateway/demo/index.html` orqali
ochiladi. Uslublar, JavaScript modullari va generatsiya qilingan logistika suratlari
`gateway/demo/assets/` ichida. Resurslar gateway’dan yuklanadi. Tashqi CDN yoki frontend build
bosqichi talab qilinmaydi.

## Ekranlar

| Ekran | Asosiy amallar |
| --- | --- |
| Kirish | Login va parol bilan kirish, parolni ko‘rsatish, namoyish hisobini tanlash |
| Umumiy ko‘rinish | Jami buyurtmalar, yo‘ldagilar, yetkazilganlar ulushi va o‘rtacha vaqt. Holatni bosish ro‘yxatni filtrlaydi |
| Buyurtmalar | Kod, ism, telefon va manzil bo‘yicha qidirish. Holat filtrlari va sahifalab yuklash |
| Buyurtma tafsilotlari | Qabul qiluvchi, telefon, manzil, kuryer va bosqichlar. Kuzatuv havolasini nusxalash va navbatdagi amal |
| Yetkazmalarim | Kuryerga biriktirilgan faol va yakunlangan buyurtmalar. Qo‘ng‘iroq qilish va topshirishni belgilash |
| Foydalanuvchilar | Administrator jamoa a’zolari, ularning roli va faolligini ko‘radi hamda yangi hisob yaratadi |
| Kuzatish | `/?track=CRY-…` ommaviy havolasi yetkazma holati va tarixini ko‘rsatadi |
| Jurnal | Joriy seansdagi API holat kodi, yo‘li, mavjud so‘rov ID’si va javobi. Tokenlar jurnalga chiqarilmaydi |

## Vizual tizim

- Oq, osmonrang va yalpiz tusidagi fonlar, yarim shaffof kartalar va ko‘k asosiy tugmalar.
  Kunduzgi yuk ortish, jo‘natmani skanerlash, ombor hovlisi va yetkazilgan posilka tasvirlari
  kirish, boshqaruv paneli, buyurtmalar va kuzatuv sahifalarida ishlatiladi.
- Holat belgilarida rang bilan birga matn bor. Ro‘yxat, grafik va buyurtma tafsilotlari bir xil
  bosqich nomlarini ishlatadi.
- Buyurtma yaratish va tafsilotlar yon oynada ochiladi. Telefonda oyna ekranni egallaydi.
  Escape va yopish tugmasi ishlaydi. Buyurtma jadvali ixcham qatorlarga moslashadi.
- Yuklanish, xato va bo‘sh holatlarda keyingi qadam ko‘rsatiladi. Ombordagi buyurtmada
  yo‘lga chiqarish tugmasi kuryer tayinlangach paydo bo‘ladi.
- Grafiklar haqiqiy API ma’lumotlariga asoslangan. Buyurtmalar oqimi va kuryer yuklamasi
  jadval ko‘rinishida ham ochiladi.
- Sahifa, yon oynalar va grafik kirishlarida qisqa animatsiyalar mavjud.
  `prefers-reduced-motion` animatsiyalarni o‘chiradi. Boshqaruvlarda klaviatura fokusi ko‘rinadi.

## Texnik oqim

Frontend gateway’dagi mavjud `/api/v1/` endpointlardan foydalanadi. Access va refresh tokenlar
sahifa xotirasida saqlanadi. Parallel so‘rovlar bitta token yangilanishini kutadi. Chiqish amali
hisobga tegishli interfeys ma’lumotlarini va seans jurnalini tozalaydi.

Lokal brauzer namoyishi uchun `make run-local`. Docker, PostgreSQL va RabbitMQ muhiti
[deployment.md](deployment.md) da ko‘rsatilgan.
