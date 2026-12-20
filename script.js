// UZINmove starter: lightweight interactive navigation enhancement.
document.querySelectorAll('a[href^="#"]').forEach(link => {
  link.addEventListener('click', () => {
    const target = document.querySelector(link.getAttribute('href'));
    if (target) target.setAttribute('tabindex', '-1');
  });
});

// UZINmove registration — добавлено без удаления старого кода.
(() => {
  if (document.getElementById('uzin-registration')) return;

  const prices = [
    { name: 'Лохмач', price: 1000 },
    { name: 'Гонзалята', price: 2000 },
    { name: 'Прошаренные', price: 3000 }
  ];

  const style = document.createElement('style');
  style.textContent = `
    #uzin-registration {
      position:fixed; inset:0; z-index:99999;
      background:rgba(5,15,30,.78); display:none;
      overflow-y:auto; padding:20px;
      font-family:Arial,sans-serif;
    }
    #uzin-registration .ur-box {
      max-width:560px; margin:25px auto; padding:26px;
      background:white; color:#172033; border-radius:22px;
    }
    #uzin-registration h2 {font-size:26px;margin:0 0 10px}
    #uzin-registration p {color:#667085;line-height:1.5}
    #uzin-registration label {
      display:block;font-weight:600;margin:17px 0 7px;
    }
    #uzin-registration input,#uzin-registration select {
      width:100%;padding:14px;border:1px solid #ccd3df;
      border-radius:10px;font-size:16px;box-sizing:border-box;
      background:white;color:#172033;
    }
    #uzin-registration .ur-close {
      float:right;border:0;background:#eef1f5;
      border-radius:50%;width:38px;height:38px;font-size:22px;
    }
    #uzin-registration .ur-plan {
      border:2px solid #dce2e9;border-radius:14px;
      padding:15px;margin:12px 0;cursor:pointer;
    }
    #uzin-registration .ur-plan:has(input:checked) {
      border-color:#43c99a;background:#effcf6;
    }
    #uzin-registration .ur-plan label {
      display:flex;align-items:center;gap:10px;margin:0;
      cursor:pointer;
    }
    #uzin-registration .ur-plan input {width:auto}
    #uzin-registration .ur-price {margin-left:auto;font-weight:700}
    #uzin-registration .ur-old {
      color:#9299a5;text-decoration:line-through;margin-right:6px;
    }
    #uzin-registration .ur-button {
      width:100%;padding:16px;border:0;border-radius:12px;
      background:#43c99a;color:#102033;font-size:17px;
      font-weight:700;margin-top:20px;
    }
    #uzin-registration .ur-message {font-weight:600;margin-top:10px}
  `;
  document.head.appendChild(style);

  const modal = document.createElement('div');
  modal.id = 'uzin-registration';
  modal.innerHTML = `
    <div class="ur-box">
      <button type="button" class="ur-close" aria-label="Закрыть">×</button>
      <h2>Регистрация в UZINmove</h2>
      <p>Заполните анкету и выберите подходящий тариф.</p>

      <form id="ur-form">
        <label>Ваше имя *</label>
        <input name="name" required placeholder="Введите имя">

        <label>Номер телефона *</label>
        <input name="phone" type="tel" required placeholder="+998">

        <label>Электронная почта</label>
        <input name="email" type="email" placeholder="example@mail.com">

        <label>Кто вы? *</label>
        <select name="role" required>
          <option value="">Выберите вариант</option>
          <option>Клиент</option>
          <option>Тренер</option>
          <option>Реабилитолог</option>
          <option>Представитель организации</option>
        </select>

        <label>Откуда вы узнали о нас? *</label>
        <select name="source" required>
          <option value="">Выберите источник</option>
          <option>Instagram</option>
          <option>Telegram</option>
          <option>TikTok</option>
          <option>YouTube</option>
          <option>Google / поиск</option>
          <option>От друзей или знакомых</option>
          <option>Реклама</option>
          <option>Другое</option>
        </select>

        <label>Есть ли у вас промокод?</label>
        <input id="ur-promo" name="promo" placeholder="Введите промокод">

        <div id="ur-promo-message" class="ur-message"></div>

        <label>Выберите тариф *</label>
        <div id="ur-plans">
          ${prices.map((p, i) => `
            <div class="ur-plan">
              <label>
                <input type="radio" name="plan" value="${i}" required>
                <span>${p.name}</span>
                <span class="ur-price" data-price="${p.price}">
                  ${p.price.toLocaleString('ru-RU')} UZS
                </span>
              </label>
            </div>
          `).join('')}
        </div>

        <p id="ur-total">Выберите тариф для расчёта стоимости.</p>

        <button class="ur-button" type="submit">Отправить анкету</button>
        <div id="ur-result" class="ur-message" role="status"></div>
      </form>
    </div>
  `;
  document.body.appendChild(modal);

  const promo = modal.querySelector('#ur-promo');
  const promoMessage = modal.querySelector('#ur-promo-message');
  const total = modal.querySelector('#ur-total');
  const result = modal.querySelector('#ur-result');

  function promoValid() {
    return promo.value.trim().toUpperCase() === 'PASHA';
  }

  function updatePrices() {
    const valid = promoValid();
    promoMessage.textContent = promo.value.trim()
      ? valid ? '✓ Промокод PASHA применён: скидка 10%'
              : 'Промокод не найден'
      : '';

    modal.querySelectorAll('.ur-price').forEach(el => {
      const original = Number(el.dataset.price);
      const discounted = Math.round(original * 0.9);
      el.innerHTML = valid
        ? `<span class="ur-old">${original.toLocaleString('ru-RU')}</span>
           ${discounted.toLocaleString('ru-RU')} UZS`
        : `${original.toLocaleString('ru-RU')} UZS`;
    });

    updateTotal();
  }

  function updateTotal() {
    const selected = modal.querySelector('input[name="plan"]:checked');
    if (!selected) {
      total.textContent = 'Выберите тариф для расчёта стоимости.';
      return;
    }
    const original = prices[Number(selected.value)].price;
    const amount = promoValid() ? Math.round(original * 0.9) : original;
    total.innerHTML = promoValid()
      ? `Итого: <span class="ur-old">${original.toLocaleString('ru-RU')} UZS</span>
         <strong>${amount.toLocaleString('ru-RU')} UZS</strong>`
      : `Итого: <strong>${amount.toLocaleString('ru-RU')} UZS</strong>`;
  }

  promo.addEventListener('input', updatePrices);
  modal.querySelectorAll('input[name="plan"]').forEach(el =>
    el.addEventListener('change', updateTotal)
  );

  function openRegistration() {
    modal.style.display = 'block';
    document.body.style.overflow = 'hidden';
  }

  function closeRegistration() {
    modal.style.display = 'none';
    document.body.style.overflow = '';
  }

  
  document.addEventListener('click', function(event) {
  const link = event.target.closest('a.button[href="#start"]');

  if (link) {
    event.preventDefault();
    event.stopPropagation();

    if (typeof openRegistration === 'function') {
      openRegistration();
    } else {
      console.error('UZINmove: функция openRegistration не найдена');
    }
  }
}, true);

  modal.querySelector('.ur-close').addEventListener('click', closeRegistration);

  modal.addEventListener('click', event => {
    if (event.target === modal) closeRegistration();
  });

  document.addEventListener('keydown', event => {
    if (event.key === 'Escape') closeRegistration();
  });

  modal.querySelector('#ur-form').addEventListener('submit', event => {
    event.preventDefault();
    const data = new FormData(event.target);
    const plan = prices[Number(data.get('plan'))];
    const amount = promoValid() ? Math.round(plan.price * 0.9) : plan.price;

    result.textContent =
      `Анкета заполнена! Тариф: ${plan.name}. Стоимость: ${amount.toLocaleString('ru-RU')} UZS. Это тестовая заявка.`;

    modal.querySelector('.ur-button').textContent = 'Анкета заполнена';
  });
})();

