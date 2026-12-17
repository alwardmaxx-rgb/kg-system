#!/bin/sh
# تثبيت نظام خلدون جميل على خادم Ubuntu جديد بأمر واحد:  sh deploy.sh
# يثبّت Docker، ويسأل عن النطاق، ويكتب .env، ويشغّل النظام مع HTTPS. آمن لإعادة التشغيل.
set -e
cd "$(dirname "$0")"
[ "$(id -u)" = "0" ] || { echo "شغّله بالمستخدم root:  sudo sh deploy.sh"; exit 1; }

if ! command -v docker >/dev/null 2>&1; then
  echo "== تثبيت Docker =="
  curl -fsSL https://get.docker.com | sh
fi

if [ ! -f .env ]; then
  echo "== الإعداد الأول =="
  printf "نطاق النظام (مثل system.khaldonexchange.com): "; read DOMAIN
  [ -n "$DOMAIN" ] || { echo "النطاق مطلوب"; exit 1; }
  printf "نطاق تطبيق العملاء إن كان منفصلاً (مثل app.khaldonexchange.com) أو Enter للتخطي: "; read APP
  printf "WA_TOKEN من Meta (أو Enter وتضيفه لاحقاً في ملف .env): "; read WA_TOKEN
  printf "WA_PHONE_ID من Meta (أو Enter): "; read WA_PHONE_ID
  SITE="$DOMAIN"; [ -n "$APP" ] && SITE="$DOMAIN, $APP"
  cp .env.example .env
  sed -i "s|^SITE_ADDRESS=.*|SITE_ADDRESS=$SITE|; s|^CUSTOMER_HOST=.*|CUSTOMER_HOST=$APP|; s|^WA_TOKEN=.*|WA_TOKEN=$WA_TOKEN|; s|^WA_PHONE_ID=.*|WA_PHONE_ID=$WA_PHONE_ID|" .env
  chmod 600 .env
fi
SITE_ADDRESS=$(grep "^SITE_ADDRESS=" .env | cut -d= -f2-)

# مجلد البيانات يجب أن يملكه مستخدم التطبيق داخل الحاوية (1000)
mkdir -p data && chown -R 1000:1000 data

if command -v ufw >/dev/null 2>&1 && ufw status | grep -q active; then ufw allow 22 >/dev/null; ufw allow 80 >/dev/null; ufw allow 443 >/dev/null; fi

echo "== التشغيل =="
docker compose -f docker-compose.https.yml up -d --build

echo
echo "تم. افتح: https://${SITE_ADDRESS%%,*}"
echo "- أول شاشة: إنشاء حساب المدير العام."
echo "- تأكد أن سجل A للنطاق يشير إلى عنوان هذا الخادم، وإلا لن تصدر شهادة HTTPS."
echo "- مفتاح تشفير وثائق الهوية في data/file.key: احفظ نسخة منه خارج الخادم."
echo "- لتعديل الإعدادات لاحقاً: nano .env ثم sh deploy.sh"
