// Bahasa Malaysia text for the Almanac. Pages keep their English keys (the nav and links use them); the i18n layer
// translates the nav labels. Data-driven parts (yield and lens descriptions) are translated by i18n.js.
import { glyph } from "./icon.js";

export const BM_TEXT = {
  terrain: `Setiap heks mempuratakan sampel ketinggian ETOPO1 di dalamnya. Relief datang daripada ketinggian purata dan
    kekasaran (sisihan piawai) sampel tersebut; bayang datang daripada beza ketinggian dengan heks jiran, disinari dari barat laut.`,
  cover: `Warna asas setiap heks ialah kumpulan litupan tanah dominannya: kumpulan terbesar antara sampel darat di dalamnya.
    Simbol kecil menunjukkan campurannya: pokok mengikut bahagian hutan, manakala ladang, rumput paya, belukar dan rumpun
    rumput menandakan tanah ladang, tanah lembap, semak dan padang rumput.`,
  foreign: `Tanah asing (Thailand, Indonesia, Singapura, Brunei dan Filipina) dilukis di bawah kabus nipis: ia ditunjukkan
    sebagai konteks dan tidak dipetakan secara terperinci.`,
  lenses1: "Kanta mewarnakan semula peta mengikut satu ukuran, dibina daripada data daerah",
  lenses2: `Setiap heks disampel pada 7 titik. Daerah yang meliputi sebahagian titik itu dianggap meliputi bahagian heks yang
    sama. Daerah yang terlalu kecil untuk mana-mana sampel (Putrajaya) ditambah ke heksnya sendiri. Nilai dipuratakan bagi
    daerah dalam sesebuah heks, diwajarkan mengikut penduduk.`,
  lenses3: "Petunjuk menunjukkan bilangan heks pada setiap nilai. Halakan atau seret padanya untuk menunjukkan julat itu sahaja di peta.",
  scale: "Skala",
  better: "lebih tinggi lebih baik",
  worse: "lebih tinggi lebih buruk",
  resources: `Sumber asli menandakan daerah minyak &amp; gas, ladang dan tanaman utama negara pada jubin tempat ia berada.
    Hanya tapak yang bermakna ditunjukkan: ambang setiap jenis ada dalam keterangannya. Apabila dizum keluar, heks
    menunjukkan sumber berkedudukan tertingginya; zum masuk untuk melihat lebih banyak. Tekan <b>R</b> untuk menunjuk atau
    menyembunyikannya.`,
};

const YIELD_BM = {
  food: ["Makanan", "Pekerja dalam pertanian, perhutanan &amp; perikanan (termasuk estet kelapa sawit dan getah). Anggaran: KDNK sektor ÷ keluaran per pekerja DOSM di negeri itu, diskalakan kepada penduduk bekerja Survei Tenaga Buruh."],
  production: ["Pengeluaran", "Pekerja dalam pembuatan, pembinaan dan perlombongan (termasuk minyak &amp; gas). Dianggarkan dengan cara yang sama seperti Makanan."],
  gold: ["Emas (KDNK)", "Keluaran dalam negeri kasar setahun dalam ringgit pada harga malar 2015, dikira di tempat kerja dilakukan (KDNK DOSM mengikut negeri dan daerah). KDNK daerah hanya diterbitkan bagi 2015–2020: angka terkini sesebuah daerah ialah KDNK terkini negerinya bagi setiap sektor, dibahagikan mengikut bahagian daerah itu dalam sektor tersebut pada 2020. W.P. Putrajaya termasuk dalam W.P. Kuala Lumpur dalam jadual KDNK DOSM."],
  science: ["Sains", "Guru sekolah rendah dan menengah kerajaan (KPM) serta staf akademik universiti awam (KPT), dikira di tempat mereka mengajar."],
  culture: ["Perkhidmatan", "Pekerja dalam sektor perkhidmatan: perdagangan, pengangkutan, kewangan, pelancongan, pendidikan, kesihatan dan kerajaan. Dianggarkan dengan cara yang sama seperti Makanan."],
  population: ["Penduduk", "Penduduk, warganegara dan bukan warganegara (anggaran penduduk DOSM)."],
  unemployment: ["Pengangguran", "Penganggur ÷ tenaga buruh (Survei Tenaga Buruh DOSM)."],
};

export function bmPages(data, { h2, esc }) {
  return {
    "About this map": () => `
      ${h2("pedia", "📖", "Tentang peta ini")}
      <p>Inilah Malaysia yang sebenar, dilukis seperti permainan strategi. Tiada yang direka: setiap jubin, bandar dan angka
      datang daripada data terbuka kerajaan Malaysia (data.gov.my dan OpenDOSM) serta data peta asas global, yang
      disenaraikan di bawah <i>Sumber data</i>. Ia diadaptasi daripada
      <a href="https://karpathy.ai/usaciv" target="_blank" rel="noopener">usaciv</a> karya Andrej Karpathy.</p>
      <h4>Cara ia dibina</h4>
      <p>Semenanjung Malaysia, Sarawak, Sabah dan Labuan diunjurkan (Albers luas sama, kedudukan sebenar) dan dipotong kepada
      ${data.world.grid.cols}×${data.world.grid.rows} heks, setiap satu 12 km dari bucu ke bucu (kira-kira 94 km²). Setiap
      heks dimiliki oleh negeri dan daerah yang meliputi sebahagian besarnya, berdasarkan fail sempadan DOSM sendiri. Rupa
      bumi datang daripada sampel ketinggian di dalam setiap heks.</p>
      <p><b>Bandar</b>: Setiap daerah pentadbiran ialah sebuah bandar, dinamakan sempena pekan utamanya. Daerah yang pekannya
      membentuk satu kawasan bina yang bersambung digabungkan menjadi satu konurbasi: Kuala Lumpur Raya (Lembah Klang: Kuala
      Lumpur, Petaling, Gombak, Hulu Langat, Klang, Sepang, Putrajaya), Pulau Pinang (George Town dan Seberang Perai), Johor
      Bahru (bersama Kulai) dan Kota Kinabalu (bersama Penampang dan Putatan). Angkanya meliputi seluruh daerah atau
      konurbasi, bukan pekan itu sahaja.</p>
      <h4>Kawalan</h4>
      <p>Seret atau kekunci anak panah / WASD untuk menggerakkan peta · tatal, +/– atau klik dua kali untuk zum · klik bandar
      atau negeri untuk membukanya · / atau ⌘K untuk mencari · L untuk menukar kanta · R untuk menunjuk atau menyembunyikan
      sumber asli · ? untuk semua pintasan · Esc untuk menutup.</p>
      <p>Bar alamat sentiasa menyimpan pautan kepada apa yang anda lihat (kanta, pilihan dan paparan); gunakan <i>Kongsi</i>
      untuk menyalinnya atau memuat turun gambar.</p>
      <h4>Bahasa</h4>
      <p>Gunakan suis <b>BM | EN</b> di bar atas untuk bertukar antara Bahasa Malaysia dan English. Nama tempat, syarikat dan
      set data dikekalkan seperti yang diterbitkan, dan sebahagian nota teknikal sumber data kekal dalam bahasa asalnya.</p>`,
    Yields: () => `
      ${h2("y-production", "⚙️", "Hasil")}
      <p>Hasil ala Civilization dipadankan dengan ukuran sebenar. <b>Emas ialah KDNK</b>: keluaran setahun, dikira di tempat
      kerja dilakukan. Makanan, Pengeluaran dan Perkhidmatan mengira pekerja mengikut sektor, dianggarkan daripada KDNK sektor
      dan keluaran per pekerja DOSM (DOSM tidak menerbitkan guna tenaga mengikut sektor di bawah peringkat negeri). Sains
      mengira guru dan pensyarah.</p>
      <table>${data.nation.yields.map((y) => {
        const [label, desc] = YIELD_BM[y.key] || [esc(y.label), esc(y.description)];
        return `<tr><td class="ic" style="color:${esc(y.color)}">${glyph(y, 26)}</td><td><b style="color:${esc(y.color)}">${label}</b><br>${desc}</td></tr>`;
      }).join("")}</table>
      <h4>Taraf hidup</h4>
      <p>Pengangguran = penganggur ÷ tenaga buruh (Survei Tenaga Buruh). Pendapatan ialah pendapatan kasar <i>bulanan</i>
      isi rumah penengah daripada Survei Pendapatan &amp; Perbelanjaan Isi Rumah; kemiskinan ialah peratusan isi rumah di
      bawah Pendapatan Garis Kemiskinan.</p>`,
    States: () => `
      ${h2("terrain", "🗺️", "Negeri")}
      <p>Klik mana-mana heks darat tanpa bandar untuk membuka negerinya. Angka sesebuah negeri ialah jumlah dan nilai penengah
      negeri daripada jadual yang sama seperti bandar (${esc(data.nation.vintage)}${data.nation.gdp_vintage ? `; KDNK daripada ${esc(data.nation.gdp_vintage)}` : ""}),
      bukan jumlah bandar-bandarnya, jadi kawasan luar bandar turut dikira.</p>
      <p><b>Kedudukan</b> ("#3 daripada 16") membandingkan 13 negeri dan 3 wilayah persekutuan; 1 ialah yang terbesar.
      Putrajaya tiada KDNK tersendiri dalam jadual DOSM (ia termasuk dalam Kuala Lumpur), jadi ia tidak disenaraikan bagi Emas.</p>
      <p>Kuala Lumpur Raya merangkumi W.P. Kuala Lumpur, Selangor dan Putrajaya dan disenaraikan di bawah setiap satu, dengan
      angka seluruh konurbasi.</p>`,
  };
}
