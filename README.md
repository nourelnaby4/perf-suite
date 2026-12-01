# perf-suite

منظومة متكاملة وخفيفة وقابلة لإعادة الاستخدام لاختبار الأداء والحمل والضغط (**Smoke, Load, Stress, Spike**) باستخدام **Grafana k6** داخل حاوية Docker مستقلة (بدون `docker-compose`) ومراقبة موارد النظام والهاردوير بالتزامن عبر **atop**.

---

## هيكل المجلدات

```text
perf-suite/
├── docker-setup.sh          # إعداد شبكة perf-net وحاوية k6-service المستقلة
├── run-perf.sh              # السكريبت الرئيسي لتشغيل k6 + atop معاً
├── profiles/
│   └── example-project.env  # قالب إعدادات مشروع/بيئة قابل للنسخ والتخصيص
├── results/                 # نتائج كل تشغيل: <PROJECT>_<CASE>_<YYYYMMDD-HHMMSS>/
└── scripts/
    ├── lib/
    │   ├── config.js        # قراءة متغيرات البيئة وتحويل الـ Stages
    │   ├── auth.js          # JWT ثابت أو تسجيل دخول ديناميكي
    │   ├── http.js          # إرسال طلبات HTTP/JSON
    │   ├── data.js          # قراءة ملفات Payload أو مصفوفات بيانات الاختبار
    │   └── checks.js        # التحقق من الاستجابة وبناء Thresholds والتقارير
    └── cases/
        ├── smoke.js         # اختبار جاهزية وسلامة سريع
        ├── load.js          # اختبار حمل طبيعي متوقع
        ├── stress.js        # اختبار ضغط تصاعدي لكشف نقطة التشبع والانهيار
        └── spike.js         # اختبار صدمة مفاجئة وقياس التعافي
```

---

## 1. الإعداد الأولي والتحقق

### أ) تثبيت المتطلبات على الخادم المضيف (Linux / WSL)
```bash
sudo apt-get update && sudo apt-get install -y atop jq
chmod +x docker-setup.sh run-perf.sh
```

### ب) تشغيل شبكة Docker وحاوية `k6-service` المستقلة
```bash
./docker-setup.sh
```

**التحقق:**
```bash
docker ps --filter "name=k6-service"
docker exec k6-service k6 version
```

> لربط حاوية مشروع أخرى بنفس الشبكة دون تعديل البنية:
> ```bash
> docker network connect perf-net <target-container-name>
> ```
> بعدها يمكن استهدافها مباشرة عبر اسم الحاوية مثل `BASE_URL=http://<target-container-name>:8000`، أو استهداف خدمة محلية على الـ Host عبر `BASE_URL=http://host.docker.internal:8080`.

---

## 2. تشغيل الاختبارات

```bash
./run-perf.sh profiles/example-project.env smoke
./run-perf.sh profiles/example-project.env load
./run-perf.sh profiles/example-project.env stress
./run-perf.sh profiles/example-project.env spike
```

يمرر السكريبت أي خيارات إضافية لـ `k6` بعد `--`:
```bash
./run-perf.sh profiles/example-project.env smoke -- --http-debug=full
```

كل تشغيل ينشئ مجلداً مستقلاً داخل `results/<PROJECT>_<CASE>_<YYYYMMDD-HHMMSS>/` يحتوي على:
- `summary.txt` و `summary.json`: ملخص `k6` النصي والـ JSON.
- `k6.log`: المخرجات الكاملة للتشغيل.
- `atop.raw`: سجل موارد النظام والهاردوير كل ثانية لنفس نافذة الاختبار.
- `meta.txt`: توقيت البداية والنهاية وكود الخروج.

---

## 3. إضافة مشروع جديد (Profile)

1. انسخ القالب إلى ملف جديد داخل `profiles/` (ملاحظة: ملفات `profiles/*.env` غير المتضمنة كـ `example-project.env` مُتجاهَلة تلقائياً في `.gitignore` لحماية التوكنات):
   ```bash
   cp profiles/example-project.env profiles/orders-api.env
   ```
2. عدّل القيم الأساسية في `profiles/orders-api.env`:
   ```env
   PROJECT_NAME=orders-api
   BASE_URL=http://host.docker.internal:3000
   ENDPOINT=/api/v1/orders
   METHOD=GET
   AUTH_URL=/api/v1/auth/login
   AUTH_PAYLOAD={"email":"perf@example.com","password":"secret"}
   AUTH_TOKEN_FIELD=data.token
   EXPECTED_STATUS=200
   THRESHOLD_P95_MS=400
   THRESHOLD_P99_MS=900
   THRESHOLD_ERROR_RATE=0.01
   ```
3. شغّل مباشرة دون لمس أي كود:
   ```bash
   ./run-perf.sh profiles/orders-api.env smoke
   ```

---

## 4. إضافة سيناريو اختبار جديد (Custom Case)

لإضافة ميزة جديدة (مثلاً `POST` لإنشاء طلب ثم `GET` للتحقق منه):

1. أنشئ ملفاً جديداً داخل `scripts/cases/` مثل `scripts/cases/create-order.js`:
   ```javascript
   import { sleep } from 'k6';
   import { loadConfig, envInt, envStr } from '../lib/config.js';
   import { authenticate } from '../lib/auth.js';
   import { sendRequest } from '../lib/http.js';
   import { validateResponse, buildThresholds, createSummaryHandler } from '../lib/checks.js';

   const config = loadConfig();

   export const options = {
     vus: envInt('LOAD_VUS', 10),
     duration: envStr('LOAD_HOLD', '2m'),
     thresholds: buildThresholds(config),
   };

   export function setup() {
     return { token: authenticate(config) };
   }

   export default function (data) {
     const createRes = sendRequest(config, {
       method: 'POST',
       endpoint: '/api/v1/orders',
       token: data.token,
       body: config.body || { itemId: 101, qty: 1 },
       tagName: 'POST /api/v1/orders',
     });
     validateResponse(createRes, { ...config, expectedStatus: 201 });

     const orderId = createRes.json('id');
     if (orderId) {
       const getRes = sendRequest(config, {
         method: 'GET',
         endpoint: `/api/v1/orders/${orderId}`,
         token: data.token,
         tagName: 'GET /api/v1/orders/:id',
       });
       validateResponse(getRes, { ...config, expectedStatus: 200 });
     }

     if (config.thinkTimeSec > 0) sleep(config.thinkTimeSec);
   }

   export const handleSummary = createSummaryHandler(config);
   ```
2. شغّله فوراً عبر `run-perf.sh`:
   ```bash
   ./run-perf.sh profiles/orders-api.env create-order
   ```
