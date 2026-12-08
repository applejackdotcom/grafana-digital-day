# Senin (ve Tuna'nın) yapacakları

Kod, testler, dashboard ve README hazır. Aşağıdakiler ya sizin hesaplarınızı ya da sizin
kararınızı gerektiriyor. Sırayla gidin. ⭐ işaretli olanlar zorunlu teslim için gerekli.

## 1. İsimler ✅
İki isim de (Deniz Karasakal & Tuna Taçkın) panel footer'ına, data source sayfasına, `plugin.json` dosyalarına, dashboard'a ve README'ye eklendi.

## 2. Kendi verileriniz (isteğe bağlı ama projenin ruhu bu)
1. `config/config.example.json` dosyasını `config/config.json` olarak kopyalayın ve `github_user`
   alanına GitHub kullanıcı adınızı yazın.
2. `config/schedule.example.json` dosyasını `config/schedule.json` olarak kopyalayın ve **gerçek ders
   programınızı** yazın. Örnekteki saatleri ben tahmin ettim (takviminde gördüğüm AD213 10:00 ve
   FILM429 13:00 dışında).
3. **ActivityWatch'ı kurun**: <https://activitywatch.net/downloads/>. Ekran süresi verisi bundan geliyor.
   İlk açılışta macOS "Erişilebilirlik / Ekran Kaydı" izni isteyecek, izni siz vermelisiniz.
   Birkaç gün kayıt yapmasına izin verin.
4. (İsteğe bağlı) ChatGPT kullanıyorsanız: Settings → Data controls → Export data. Gelen zip'teki
   `conversations.json` dosyasının yolunu `config.json` içinde `chatgpt_export` alanına yazın.
5. (İsteğe bağlı) Daylio: More → Export entries → CSV. Yolunu `mood_csv` alanına yazın.
6. Verileri toplayın:
   ```bash
   GITHUB_TOKEN=$(gh auth token) python3 collectors/collect_all.py
   ```
   Not: bu komut `data/events.csv` dosyasındaki örnek verinin üstüne yazar. Demo videosu için
   örnek veriyi kullanmak isterseniz `python3 collectors/sample_data.py` ile geri dönebilirsiniz.

## 3. Çalıştırma
- **Docker ile (hocanın kullandığı yol):** Docker Desktop'ı kurun (<https://www.docker.com/products/docker-desktop/>),
  sonra proje klasöründe `docker compose up` komutunu çalıştırın ve <http://localhost:3000> adresini açın.
- **Docker olmadan:** ben Grafana'yı `.grafana-local/` klasörüne indirdim. `./run-local.sh` yeterli.

## 4. Claude AI özeti (isteğe bağlı)
- <https://console.anthropic.com> üzerinden bir API anahtarı alın (az da olsa ücretli).
- Panelde **Edit → Insights & AI → Summaries: Claude API** seçin. Anahtarı panelin içindeki kutuya
  girip **Save** deyin. Anahtar sadece sizin tarayıcınızda saklanır, dashboard'a kaydedilmez.
- Anahtar yoksa **Summarize** butonu yine çalışır (çevrimdışı özet).

## 5. GitHub ⭐ bonus (+1)
```bash
git init && git add . && git commit -m "Digital Day: Grafana panel + data source"
gh repo create grafana-digital-day --public --source=. --push
```
Önce `git status` ile `data/events.csv` ve `config/config.json` dosyalarının listede **olmadığını**
kontrol edin (`.gitignore` bunları dışarıda tutuyor). Repo linkini README'deki `⟨repository link⟩`
yerine yazın.

## 6. Demo videosu ⭐ (1-2 dk) + YouTube bonus (+1)
Önerilen akış (QuickTime → New Screen Recording):
1. (10 sn) Dashboard açılıyor, footer'da "Developed by …" görünüyor.
2. (20 sn) Average week ↔ Day by day geçişi, "Color by" değişimi, bir hücrenin üstüne gelip detay gösterme.
3. (15 sn) Ders saatleri çerçeveli, yağmur noktaları, mood emojileri.
4. (20 sn) Insights kutusu, sonra "Ask Claude": grounding satırını gösterin ("k/n numbers traced to the data").
5. (15 sn) Terminalde bir collector çalıştırın: panel WebSocket üzerinden kendiliğinden yenilenir, LIVE rozeti görünür.
6. (10 sn) Data source → Save & test, query editor.

YouTube'a "Liste dışı" olarak yükleyip linki README'ye ekleyin.

## 7. Moodle teslimi ⭐ (ikiniz de aynı dosyaları yükleyin)
1. GitHub linki
2. Plugin klasörleri (zip): `node_modules` ve `dist` olmadan. Örnek:
   ```bash
   zip -r digital-day.zip . -x "*/node_modules/*" "*/dist/*" ".grafana-local/*" "data/events.csv" "config/config.json"
   ```
3. Ekran görüntüsü: `docs/screenshots/` klasöründe (isminiz görünüyor)
4. Demo videosu
5. Grup üyelerini teslim notuna yazın.

## 8. Konuşurken bilmeniz gerekenler (sunum veya soru gelirse)
- "Veriyi AI'a mı atıyoruz?" Hayır. Veriyi scriptler topluyor, istatistiği panel hesaplıyor.
  AI sadece hesaplanmış sayıları yorumluyor ve uydurduğu sayılar otomatik işaretleniyor.
- "Yağmur ekran süresini artırıyor mu?" Bunu söyleyemeyiz. Tek kişilik gözlem verisi neden-sonuç
  göstermez, sadece ilişki gösterir. Panel bu yüzden her bulguya p-değeri ve "yeterli veri yok"
  etiketi koyuyor, AI da bir sonraki hafta için küçük bir deney öneriyor.
