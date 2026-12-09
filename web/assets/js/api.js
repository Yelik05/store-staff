/* api.js — 数据访问统一入口：全部通过 PHP 接口读写 MySQL */
(function (global) {
  'use strict';

  var API_URL = 'api.php';

  function err(msg, extra) {
    var e = new Error(msg);
    if (extra) Object.keys(extra).forEach(function (k) { e[k] = extra[k]; });
    return e;
  }

  /* 现场照片上传前压缩：最长边 1600px、JPEG 0.82；失败时回退原图，不阻塞提交 */
  function compressPhoto(file) {
    if (!file || !/^image\//.test(file.type || '') || file.type === 'image/gif') return Promise.resolve(file);
    if (!window.createImageBitmap || !document.createElement) return Promise.resolve(file);
    return createImageBitmap(file, { imageOrientation: 'from-image' })
      .catch(function () { return createImageBitmap(file); })
      .then(function (bmp) {
        var scale = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
        if (scale >= 0.9 && file.size <= 1024 * 1024) {
          if (bmp.close) bmp.close();
          return file;
        }
        var canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(bmp.width * scale));
        canvas.height = Math.max(1, Math.round(bmp.height * scale));
        canvas.getContext('2d').drawImage(bmp, 0, 0, canvas.width, canvas.height);
        if (bmp.close) bmp.close();
        return new Promise(function (resolve) {
          canvas.toBlob(function (blob) {
            if (!blob || blob.size >= file.size) return resolve(file);
            var name = String(file.name || 'photo').replace(/\.[^.]+$/, '') + '.jpg';
            try {
              resolve(new File([blob], name, { type: 'image/jpeg', lastModified: Date.now() }));
            } catch (e) {
              blob.name = name;
              resolve(blob);
            }
          }, 'image/jpeg', 0.82);
        });
      })
      .catch(function () { return file; });
  }

  /* 服务端 500 / 非 JSON 时按“实际失败的接口”给出对应迁移脚本，避免笼统指向旧表清单 */
  var ACTION_TABLE_HINTS = {
    'review.list': { table: 'platform_reviews', file: 'migrations/20261203_platform_reviews.sql' },
    'review.add': { table: 'platform_reviews', file: 'migrations/20261203_platform_reviews.sql' },
    'review.reply': { table: 'platform_reviews', file: 'migrations/20261203_platform_reviews.sql' },
    'review.remove': { table: 'platform_reviews', file: 'migrations/20261203_platform_reviews.sql' },
    'newProduct.list': { table: 'new_products', file: 'migrations/20261204_new_products.sql' },
    'newProduct.save': { table: 'new_products', file: 'migrations/20261204_new_products.sql' },
    'newProduct.remove': { table: 'new_products', file: 'migrations/20261204_new_products.sql' },
    'raise.list': { table: 'raise_requests', file: 'migrations/20261207_staff_certificates.sql' },
    'raise.submit': { table: 'raise_requests', file: 'migrations/20261207_staff_certificates.sql' },
    'raise.review': { table: 'raise_requests', file: 'migrations/20261207_staff_certificates.sql' },
    'certificate.list': { table: 'staff_certificates', file: 'migrations/20261207_staff_certificates.sql' },
    'certificate.save': { table: 'staff_certificates', file: 'migrations/20261207_staff_certificates.sql' },
    'certificate.delete': { table: 'staff_certificates', file: 'migrations/20261207_staff_certificates.sql' },
    'certificate.summary': { table: 'staff_certificates', file: 'migrations/20261207_staff_certificates.sql' },
    'scrap.list': { table: 'material_scraps', file: 'migrations/20261202_material_scrap.sql' },
    'scrap.save': { table: 'material_scraps', file: 'migrations/20261202_material_scrap.sql' },
    'scrap.remove': { table: 'material_scraps', file: 'migrations/20261202_material_scrap.sql' },
    'goodsLoss.list': { table: 'goods_loss_records', file: 'migrations/20261214_goods_loss.sql' },
    'goodsLoss.save': { table: 'goods_loss_records', file: 'migrations/20261214_goods_loss.sql' },
    'goodsLoss.remove': { table: 'goods_loss_records', file: 'migrations/20261214_goods_loss.sql' },
    'goodsLoss.paid': { table: 'goods_loss_records', file: 'migrations/20261214_goods_loss.sql' },
    'orderSync.config': { table: 'tastien_sync_config 等同步表', file: 'migrations/20261216_tastien_order_sync.sql' },
    'orderSync.save': { table: 'tastien_sync_config 等同步表', file: 'migrations/20261216_tastien_order_sync.sql' },
    'orderSync.test': { table: 'tastien_sync_config 等同步表', file: 'migrations/20261216_tastien_order_sync.sql' },
    'orderSync.run': { table: 'tastien_sync_config 等同步表', file: 'migrations/20261216_tastien_order_sync.sql' },
    'orderSync.logs': { table: 'tastien_sync_logs', file: 'migrations/20261216_tastien_order_sync.sql' },
    'hrSync.config': { table: 'hr_sync_config 等 HR 同步表', file: 'migrations/20261225_hr_schedule_attendance.sql' },
    'hrSync.save': { table: 'hr_sync_config 等 HR 同步表', file: 'migrations/20261225_hr_schedule_attendance.sql' },
    'hrSync.test': { table: 'hr_sync_config 等 HR 同步表', file: 'migrations/20261225_hr_schedule_attendance.sql' },
    'hrSync.run': { table: 'hr_sync_config 等 HR 同步表', file: 'migrations/20261225_hr_schedule_attendance.sql' },
    'hrSync.logs': { table: 'hr_sync_logs', file: 'migrations/20261225_hr_schedule_attendance.sql' },
    'hrSync.attendance': { table: 'hr_attendance_daily', file: 'migrations/20261225_hr_schedule_attendance.sql' },
    'hrSync.schedule': { table: 'hr_schedules', file: 'migrations/20261225_hr_schedule_attendance.sql' },
    'order.list': { table: 'tastien_orders', file: 'migrations/20261216_tastien_order_sync.sql' },
    'order.get': { table: 'tastien_orders', file: 'migrations/20261216_tastien_order_sync.sql' },
    'order.meals': { table: 'tastien_meal_logs', file: 'migrations/20261216_tastien_order_sync.sql' },
    'order.broadcast.queue': { table: 'tastien_broadcast_queue', file: 'migrations/20261216_tastien_order_sync.sql' },
    'broadcast.config': { table: 'broadcast_queue', file: 'migrations/20261209_broadcast_queue.sql' },
    'broadcast.save': { table: 'broadcast_queue', file: 'migrations/20261209_broadcast_queue.sql' },
    'broadcast.queue': { table: 'broadcast_queue', file: 'migrations/20261209_broadcast_queue.sql' },
    'broadcast.pending': { table: 'broadcast_queue', file: 'migrations/20261209_broadcast_queue.sql' },
    'broadcast.mark': { table: 'broadcast_queue', file: 'migrations/20261209_broadcast_queue.sql' },
    'broadcast.sweep': { table: 'broadcast_queue', file: 'migrations/20261209_broadcast_queue.sql' },
    'broadcast.backfill': { table: 'broadcast_queue', file: 'migrations/20261209_broadcast_queue.sql' },
    'broadcast.restoreMeal': { table: 'broadcast_queue', file: 'migrations/20261209_broadcast_queue.sql' },
    'broadcast.devboardTest': { table: 'broadcast_queue', file: 'migrations/20261209_broadcast_queue.sql' },
    'order.portalList': { table: 'tastien_orders', file: 'migrations/20261216_tastien_order_sync.sql' },
    'order.portalGet': { table: 'tastien_orders / tastien_meal_logs', file: 'migrations/20261216_tastien_order_sync.sql' },
    'dorm.my': { table: 'dorm_bills / dorm_bill_shares / dorm_payments', file: 'migrations/20261204_dorm_bill_days.sql' },
    'dorm.pay': { table: 'dorm_bills / dorm_bill_shares / dorm_payments', file: 'migrations/20261204_dorm_bill_days.sql' },
    'dorm.admin.list': { table: 'dorm_bills / dorm_bill_shares / dorm_payments', file: 'migrations/20261204_dorm_bill_days.sql' },
    'dorm.admin.preview': { table: 'dorm_bill_shares', file: 'migrations/20261204_dorm_bill_days.sql' },
    'dorm.admin.save': { table: 'dorm_bills / dorm_bill_shares', file: 'migrations/20261204_dorm_bill_days.sql' },
    'dorm.admin.delete': { table: 'dorm_bills / dorm_bill_shares', file: 'migrations/20261204_dorm_bill_days.sql' },
    'dorm.admin.detail': { table: 'dorm_bill_shares / dorm_payments', file: 'migrations/20261204_dorm_bill_days.sql' },
    'dorm.admin.confirm': { table: 'dorm_payments', file: 'migrations/20261204_dorm_bill_days.sql' },
    'foodSafety.list': { table: 'food_safety_records', file: 'migrations/20261130_food_safety.sql' },
    'foodSafety.save': { table: 'food_safety_records', file: 'migrations/20261130_food_safety.sql' },
    'foodSafety.remove': { table: 'food_safety_records', file: 'migrations/20261130_food_safety.sql' },
    'foodSafety.inspection.config': { table: 'inspection_records', file: 'migrations/20261215_food_safety_inspection.sql' },
    'foodSafety.inspection.list': { table: 'inspection_records', file: 'migrations/20261215_food_safety_inspection.sql' },
    'foodSafety.inspection.create': { table: 'inspection_records', file: 'migrations/20261215_food_safety_inspection.sql' },
    'foodSafety.inspection.get': { table: 'inspection_records', file: 'migrations/20261215_food_safety_inspection.sql' },
    'foodSafety.inspection.saveResult': { table: 'inspection_results', file: 'migrations/20261215_food_safety_inspection.sql' },
    'foodSafety.inspection.submit': { table: 'inspection_records', file: 'migrations/20261215_food_safety_inspection.sql' },
    'foodSafety.inspection.revoke': { table: 'inspection_records', file: 'migrations/20261215_food_safety_inspection.sql' },
    'foodSafety.inspection.rectifyReports': { table: 'inspection_issues', file: 'migrations/20261215_food_safety_inspection.sql' },
    'foodSafety.inspection.issues': { table: 'inspection_issues', file: 'migrations/20261215_food_safety_inspection.sql' },
    'foodSafety.inspection.issueRectify': { table: 'inspection_issues', file: 'migrations/20261215_food_safety_inspection.sql' },
    'foodSafety.inspection.remove': { table: 'inspection_records', file: 'migrations/20261215_food_safety_inspection.sql' }
  };

  function dbHint(action, status, code) {
    if (code !== 'SERVER_ERROR' && !(status >= 500)) return '';
    var hit = ACTION_TABLE_HINTS[action];
    if (hit) {
      return '；接口 ' + action + ' 失败，可能缺少 ' + hit.table + ' 表，请执行 ' + hit.file;
    }
    return '；接口 ' + action + ' 失败（HTTP ' + status + '），请查看 PHP 错误日志';
  }

  /* 导入行字段归一：兼容旧版解析器输出的 workDate / emp_no / staffName 等字段名，
   * 统一成 date / empNo / name / month，避免前端解析器与导入接口版本不一致导致整批为空 */
  function normalizeImportRows(rows) {
    return (Array.isArray(rows) ? rows : []).map(function (r) {
      if (!r || typeof r !== 'object') return r;
      var o = {};
      Object.keys(r).forEach(function (k) { o[k] = r[k]; });
      if ((o.date === undefined || o.date === '') && o.workDate !== undefined) o.date = o.workDate;
      if ((o.date === undefined || o.date === '') && o.work_date !== undefined) o.date = o.work_date;
      if ((o.empNo === undefined || o.empNo === '') && o.emp_no !== undefined) o.empNo = o.emp_no;
      if ((o.name === undefined || o.name === '') && o.staffName !== undefined) o.name = o.staffName;
      if ((o.name === undefined || o.name === '') && o.staff_name !== undefined) o.name = o.staff_name;
      if ((o.month === undefined || o.month === '') && o.salaryMonth !== undefined) o.month = o.salaryMonth;
      return o;
    });
  }

  function call(action, params) {
    var url = API_URL + '?action=' + encodeURIComponent(action);
    var isForm = (typeof FormData !== 'undefined') && (params instanceof FormData);
    var opts = {
      method: 'POST',
      credentials: 'same-origin',
      cache: 'no-store',
      headers: {}
    };
    if (isForm) {
      opts.body = params;
    } else {
      opts.headers['Content-Type'] = 'application/json';
      opts.body = JSON.stringify(params || {});
    }
    return fetch(url, opts).then(function (res) {
      return res.text().then(function (text) {
        var json = null;
        try { json = JSON.parse(text); } catch (e) { json = null; }
        if (!json) {
          throw err('服务器返回异常（HTTP ' + res.status + '）' + dbHint(action, res.status, 'BAD_RESPONSE') + '，请检查 PHP 错误日志', { code: 'BAD_RESPONSE', status: res.status });
        }
        if (!json.ok) {
          var code = json.code || 'API_ERROR';
          /* 服务端已给出可读的业务/数据库错误时直接展示，不再追加推测性的迁移提示 */
          var hint = (code === 'SERVER_ERROR') ? dbHint(action, res.status, code) : '';
          throw err((json.error || '请求失败') + hint + (json.detail ? '；详情：' + json.detail : ''), {
            code: code,
            status: res.status,
            missing: json.missing,
            conflictName: json.conflictName
          });
        }
        return json.data;
      });
    }).catch(function (e) {
      if (e && e.code && e.message) throw e;
      throw err('网络连接异常，请检查网络或服务器状态', { code: 'NETWORK' });
    });
  }

  function num(v) { return U.num(v); }

  /* 只读接口短缓存：同一 key 的并发请求合并，命中内存/sessionStorage 时立即返回 */
  var inflightCache = {};
  function cached(key, ttl, fn) {
    var hit = U.cache.read(key, ttl);
    if (hit.hit) return Promise.resolve(hit.value);
    if (inflightCache[key]) return inflightCache[key];
    var p = fn().then(function (value) {
      U.cache.set(key, value);
      delete inflightCache[key];
      return value;
    }, function (e) {
      delete inflightCache[key];
      throw e;
    });
    inflightCache[key] = p;
    return p;
  }

  function calcSalary(o) {
    var gross = U.round2(num(o.baseSalary) + num(o.postAllowance) + num(o.performancePay) +
      num(o.fullAttendance) + num(o.dailyOvertimePay) + num(o.statutoryHolidayPay) +
      num(o.mealSubsidy) + num(o.transportSubsidy) + num(o.attendanceSubsidy) +
      num(o.socialSubsidy) + num(o.commission));
    var deduction = U.round2(num(o.inventoryDeduction) + num(o.lateDeduction) +
      num(o.attendanceDiff) + num(o.leaveDeduction) + num(o.disciplineDeduction) +
      num(o.otherDeduction) + num(o.insurance) + num(o.tax));
    return { grossPay: gross, deductionTotal: deduction, netPay: U.round2(gross - deduction) };
  }

  function gradeOf(total) {
    var grades = (Store.settings().grades || []).slice().sort(function (a, b) { return b.min - a.min; });
    for (var i = 0; i < grades.length; i++) if (total >= grades[i].min) return grades[i];
    return grades[grades.length - 1] || { key: 'D', min: 0, coef: 0.5, desc: '待改进' };
  }

  function expiryInfo(staff) {
    var cfg = Store.settings().expiry || { healthCert: 30, idCard: 60 };
    function calc(date, threshold) {
      if (!date) return { state: 'none', days: null };
      var days = U.diffDays(date);
      if (days < 0) return { state: 'expired', days: days };
      if (days <= threshold) return { state: 'soon', days: days };
      return { state: 'ok', days: days };
    }
    return {
      health: calc(staff.healthCertExpiry, cfg.healthCert),
      id: calc(staff.idCardExpiry, cfg.idCard)
    };
  }

  function fileUrl(key) {
    if (!key) return '';
    if (/^https?:\/\//.test(key) || key.indexOf('uploads/') === 0) return key;
    if (key.indexOf('demo/') === 0) return '';
    return 'uploads/' + key.replace(/^\/+/, '');
  }

  var Api = {
    /* ---------- 启动与账号 ---------- */
    getPublicNotice: function (id) { return call('public.notice', { id: id }); },

    scheduleList: function (params) { return call('schedule.list', params || {}); },
    scheduleSave: function (payload) { return call('schedule.save', payload || {}); },
    scheduleCancel: function (id) { return call('schedule.cancel', { id: id }); },
    scheduleRemove: function (id) { return call('schedule.remove', { id: id }); },

    bootstrap: function () { return call('auth.bootstrap'); },

    login: function (params) {
      return call('auth.login', params).then(function (res) {
        if (res && res.session) Auth.setSession(res.session);
        if (res && res.role) Auth.setPortal(res.role);
        if (U.cache) U.cache.invalidate('');
        return res;
      });
    },

    logout: function () {
      return call('auth.logout').catch(function () { return { ok: true }; }).then(function (r) {
        Auth.logout();
        if (U.cache) U.cache.invalidate('');
        return r;
      });
    },

    getMe: function () { return call('staff.me'); },

    register: function (payload) { return call('auth.register', payload); },
    checkUnique: function (params) { return call('auth.checkUnique', params); },
    resubmitRegistration: function (payload) { return call('auth.resubmit', payload); },
    updateMe: function (req) { return call('staff.updateMe', req); },
    saveMyProfile: function (payload) { return call('staff.saveMe', payload || {}); },

    listCorrections: function (filter) { return call('staff.corrections.list', filter || {}); },
    resolveCorrection: function (params) { return call('staff.corrections.resolve', params); },

    /* ---------- 档案 ---------- */
    listStaff: function (params) { return call('staff.list', params || {}); },
    getStaff: function (id) { return call('staff.get', { id: id }); },
    staffProfile: function (id) { return call('staff.profile', { id: id }); },
    reviewStaff: function (params) { return call('staff.review', params); },
    resignStaff: function (params) { return call('staff.resign', params); },
    reactivateStaff: function (staffId) { return call('staff.reactivate', { staffId: staffId }); },
    saveRemark: function (staffId, remark) { return call('staff.remark', { staffId: staffId, remark: remark }); },
    updateStaff: function (staffId, patch) { return call('staff.update', { staffId: staffId, patch: patch }); },

    /* ---------- 附件（服务器 uploads 目录） ---------- */
    uploadFile: function (file, type, category) {
      return new Promise(function (resolve, reject) {
        if (!file) return reject(err('请选择文件'));
        var ext = String(file.name || '').split('.').pop().toLowerCase();
        var isPdf = ext === 'pdf' || file.type === 'application/pdf';
        var isImg = ['jpg', 'jpeg', 'png', 'webp', 'gif'].indexOf(ext) >= 0 || /^image\/(jpeg|png|webp|gif)/.test(file.type);
        if (type === 'reimburse' || type === 'healthVerify' || type === 'license') {
          var label = type === 'healthVerify' ? '核验材料' : (type === 'license' ? '证照文件' : '报销附件');
          var reimburseOk = ['jpg', 'jpeg', 'png', 'webp', 'pdf'].indexOf(ext) >= 0 || isPdf || isImg;
          if (!reimburseOk) return reject(err(label + '支持 JPG、PNG、WEBP 或 PDF'));
          if (file.size > 10 * 1024 * 1024) return reject(err(label + '单个不能超过 10MB'));
        } else if (type === 'healthCert') {
          if (!isPdf) return reject(err('健康证需为 PDF 文件且不超过 10MB'));
          if (file.size > 10 * 1024 * 1024) return reject(err('健康证需为 PDF 文件且不超过 10MB'));
        } else if (type === 'inventory') {
          if (ext !== 'xlsx' && ext !== 'csv') return reject(err('盘点表仅支持 .xlsx 或 .csv 文件'));
          if (file.size > 10 * 1024 * 1024) return reject(err('盘点表不能超过 10MB'));
        } else {
          if (!isImg) return reject(err('图片格式不符合要求，请上传 JPG、PNG、WEBP 或 GIF'));
          var limit = type === 'photo' ? 10 * 1024 * 1024 : 20 * 1024 * 1024;
          if (file.size > limit) return reject(err('图片大小超过限制，' + (type === 'photo' ? '照片不超过 10MB' : '证件不超过 20MB')));
        }
        function send(f) {
          var fd = new FormData();
          fd.append('file', f);
          fd.append('type', type || 'idFront');
          if (category) fd.append('category', category);
          call('file.upload', fd).then(resolve).catch(reject);
        }
        if (type === 'photo') compressPhoto(file).then(send);
        else send(file);
      });
    },

    getFileUrl: function (key) { return Promise.resolve(fileUrl(key)); },

    getFileMeta: function (key) {
      if (!key) return Promise.resolve(null);
      return call('file.meta', { key: key }).catch(function () { return null; });
    },

    /* ---------- 薪资 ---------- */
    getSalary: function (month) { return call('salary.get', { month: month }); },
    getMySalaryMonths: function () { return call('salary.myMonths', {}); },
    listSalaries: function (month) { return call('salary.list', { month: month }); },
    saveSalary: function (obj) { return call('salary.save', obj); },
    deleteSalaryDraft: function (staffId, month) { return call('salary.deleteDraft', { staffId: staffId, month: month }); },
    publishSalary: function (month) { return call('salary.publish', { month: month }); },
    withdrawSalary: function (month) { return call('salary.withdraw', { month: month }); },
    markSalaryPaid: function (staffId, month, payDate) {
      return call('salary.markPaid', { staffId: staffId, month: month, payDate: payDate });
    },
    copyLastMonthSalary: function (month) { return call('salary.copyLastMonth', { month: month }); },
    previewSalaryImport: function (rows) { return call('salary.import', { rows: normalizeImportRows(rows), dryRun: 1 }); },
    importSalaries: function (rows) { return call('salary.import', { rows: normalizeImportRows(rows) }); },

    /* ---------- 量化分 ---------- */
    getScore: function (month) { return call('score.get', { month: month }); },
    getMyScores: function () { return call('score.my', {}); },
    listScores: function (month) { return call('score.list', { month: month }); },
    saveScore: function (obj) { return call('score.save', obj); },
    adjustScore: function (params) { return call('score.adjust', params || {}); },
    publishScore: function (month) { return call('score.publish', { month: month }); },
    withdrawScore: function (month) { return call('score.withdraw', { month: month }); },
    copyLastMonthScore: function (month) { return call('score.copyLastMonth', { month: month }); },

    getDimensions: function () { return call('settings.dimensions', {}); },
    saveDimensions: function (dims) { return call('settings.saveDimensions', { dims: dims }); },

    getSettings: function () { return call('settings.get', {}); },
    saveSettings: function (patch) {
      return call('settings.save', { patch: patch }).then(function (r) {
        var s = Store.settings();
        if (s && patch) Object.keys(patch).forEach(function (k) { s[k] = patch[k]; });
        if (patch && patch.siteTitle !== undefined && window.SiteTitle) window.SiteTitle.set(patch.siteTitle);
        return r;
      });
    },
    testWebhook: function (params) { return call('settings.webhook.test', params || {}); },
    testPersonalWebhook: function (params) { return call('settings.webhook.testPersonal', params || {}); },
    previewWebhookTemplate: function (params) { return call('settings.webhook.preview', params || {}); },
    webhookLogs: function (params) { return call('settings.webhook.logs', params || {}); },
    feishuPushPreview: function (params) { return call('settings.feishuPush.preview', params || {}); },
    feishuPushTest: function (params) { return call('settings.feishuPush.test', params || {}); },
    feishuPushLogs: function (params) { return call('settings.feishuPush.logs', params || {}); },

    /* ---------- 排休 ---------- */
    getMyLeave: function (month) { return call('leave.my', { month: month }); },
    leaveQuick: function (params) { return call('leave.quick', params || {}); },

    expiryAdminData: function () { return call('expiry.adminData'); },
    expiryConfig: function () { return call('expiry.config'); },
    expirySaveCategory: function (params) { return call('expiry.categorySave', params || {}); },
    expirySaveCloseTime: function (params) { return call('expiry.closeTimeSave', params || {}); },
    expiryToggleCategory: function (params) { return call('expiry.categoryToggle', params || {}); },
    expirySaveMaterial: function (params) { return call('expiry.materialSave', params || {}); },
    expiryDeleteCategory: function (params) { return call('expiry.categoryDelete', params || {}); },
    expiryDeleteMaterial: function (params) { return call('expiry.materialDelete', params || {}); },
    expiryBulkMaterials: function (params) { return call('expiry.materialBulk', params || {}); },
    expiryCheckData: function (params) { return call('expiry.checkData', params || {}); },
    expirySaveCheck: function (params) { return call('expiry.checkSave', params || {}); },
    expiryDueList: function (params) { return call('expiry.dueList', params || {}); },
    expiryDayList: function (params) { return call('expiry.dayList', params || {}); },
    expiryProcess: function (params) { return call('expiry.process', params || {}); },
    expiryPrinterStatus: function () { return call('expiry.printerStatus', {}); },
    expiryPrintLabel: function (params) { return call('expiry.printLabel', params || {}); },
    expiryPrintConfig: function () { return call('expiry.printConfig', {}); },
    expiryPrintRecords: function () { return call('expiry.printRecords', {}); },
    expiryPrintMaterial: function (params) { return call('expiry.printMaterial', params || {}); },
    expiryPrintReprint: function (params) { return call('expiry.printReprint', params || {}); },
    expiryPrintAdminData: function () { return call('expiry.printAdminData', {}); },
    expiryPrintMaterialSave: function (params) { return call('expiry.printMaterialSave', params || {}); },
    expiryPrintMaterialDelete: function (params) { return call('expiry.printMaterialDelete', params || {}); },
    publicExpiryPrintData: function () { return call('public.expiryPrintData', {}); },
    publicExpiryPrint: function (params) { return call('public.expiryPrint', params || {}); },
    publicExpiryPrintRecords: function () { return call('public.expiryPrintRecords', {}); },
    publicExpiryPrintReprint: function (params) { return call('public.expiryPrintReprint', params || {}); },

    /* ---------- 食安档案 ---------- */
    foodSafetyList: function (params) { return call('foodSafety.list', params || {}); },
    foodSafetySave: function (params) { return call('foodSafety.save', params || {}); },
    foodSafetyRemove: function (params) { return call('foodSafety.remove', params || {}); },
    foodSafetyScrap: function (params) { return call('foodSafety.scrap', params || {}); },
    inventoryGet: function (params) { return call('inventory.get', params || {}); },
    inventoryOverview: function (params) { return call('inventory.overview', params || {}); },
    inventorySave: function (params) { return call('inventory.save', params || {}); },
    inventoryImport: function (params) { return call('inventory.import', params || {}); },
    foodSafetyHealthList: function () { return call('foodSafety.healthList', {}); },
    foodSafetyLicenseGet: function () { return call('foodSafety.licenseGet', {}); },
    foodSafetyLicenseSave: function (params) { return call('foodSafety.licenseSave', params || {}); },

    /* 食安巡检 */
    inspectionConfig: function () { return call('foodSafety.inspection.config', {}); },
    inspectionList: function (params) { return call('foodSafety.inspection.list', params || {}); },
    inspectionCreate: function (params) { return call('foodSafety.inspection.create', params || {}); },
    inspectionGet: function (params) { return call('foodSafety.inspection.get', params || {}); },
    inspectionSaveResult: function (params) { return call('foodSafety.inspection.saveResult', params || {}); },
    inspectionSubmit: function (params) { return call('foodSafety.inspection.submit', params || {}); },
    inspectionRevoke: function (params) { return call('foodSafety.inspection.revoke', params || {}); },
    inspectionRectifyReports: function (params) { return call('foodSafety.inspection.rectifyReports', params || {}); },
    inspectionIssues: function (params) { return call('foodSafety.inspection.issues', params || {}); },
    inspectionIssueRectify: function (params) { return call('foodSafety.inspection.issueRectify', params || {}); },
    inspectionRemove: function (params) { return call('foodSafety.inspection.remove', params || {}); },

    /* 物料报废 */
    scrapList: function (params) { return call('scrap.list', params || {}); },
    scrapSave: function (params) { return call('scrap.save', params); },
    scrapRemove: function (params) { return call('scrap.remove', params); },

    /* 货损货赔 */
    goodsLossList: function (params) { return call('goodsLoss.list', params || {}); },
    goodsLossSave: function (params) { return call('goodsLoss.save', params); },
    goodsLossRemove: function (params) { return call('goodsLoss.remove', params); },
    goodsLossPaid: function (params) { return call('goodsLoss.paid', params); },

    /* 塔斯汀订单 / 出餐同步 */
    orderSyncConfig: function () { return call('orderSync.config', {}); },
    orderSyncSave: function (params) { return call('orderSync.save', params || {}); },
    orderSyncTest: function () { return call('orderSync.test', {}); },
    orderSyncRun: function (params) { return call('orderSync.run', params || {}); },
    orderSyncLogs: function () { return call('orderSync.logs', {}); },

    hrSyncConfig: function () { return call('hrSync.config', {}); },
    hrSyncSave: function (params) { return call('hrSync.save', params || {}); },
    hrSyncTest: function (params) { return call('hrSync.test', params || {}); },
    hrSyncTestWebhook: function (params) { return call('hrSync.testWebhook', params || {}); },
    hrSyncRun: function (params) { return call('hrSync.run', params || {}); },
    hrSyncLogs: function () { return call('hrSync.logs', {}); },
    hrAttendance: function (params) { return call('hrSync.attendance', params || {}); },
    hrSchedule: function (params) { return call('hrSync.schedule', params || {}); },
    orderList: function (params) { return call('order.list', params || {}); },
    orderGet: function (orderId) { return call('order.get', { orderId: orderId }); },
    orderMeals: function (params) { return call('order.meals', params || {}); },
    orderBroadcastQueue: function (params) { return call('order.broadcast.queue', params || {}); },
    /* ---------- 播报设置（仅超管） ---------- */
    broadcastConfig: function () { return call('broadcast.config', {}); },
    broadcastSave: function (config) { return call('broadcast.save', { config: config || {} }); },
    broadcastQueue: function (params) { return call('broadcast.queue', params || {}); },
    broadcastPending: function (params) { return call('broadcast.pending', params || {}); },
    broadcastMark: function (params) { return call('broadcast.mark', params || {}); },
    broadcastSweep: function (params) { return call('broadcast.sweep', params || {}); },
    broadcastBackfill: function (params) { return call('broadcast.backfill', params || {}); },
    broadcastRestoreMeal: function (params) { return call('broadcast.restoreMeal', params || {}); },
    broadcastDevboardTest: function (params) { return call('broadcast.devboardTest', params || {}); },
    orderPortalList: function (params) { return call('order.portalList', params || {}); },
    orderPortalGet: function (orderId) { return call('order.portalGet', { orderId: orderId }); },

    /* 顾客自助查询 */
    customerShare: function () { return call('customer.share', {}); },
    customerConfig: function () { return call('customer.config', {}); },
    customerSaveBanner: function (params) { return call('customer.saveBanner', params || {}); },
    customerBannerUpload: function (file) {
      var fd = new FormData();
      fd.append('file', file);
      return call('customer.bannerUpload', fd);
    },

    /* 宿舍水电 */
    dormMy: function () { return call('dorm.my', {}); },
    dormPay: function (params) { return call('dorm.pay', params || {}); },
    dormAdminList: function () { return call('dorm.admin.list', {}); },
    dormAdminPreview: function (month) { return call('dorm.admin.preview', { month: month }); },
    dormAdminSave: function (params) { return call('dorm.admin.save', params || {}); },
    dormAdminDelete: function (id) { return call('dorm.admin.delete', { id: id }); },
    dormAdminDetail: function (id) { return call('dorm.admin.detail', { id: id }); },
    dormAdminConfirm: function (params) { return call('dorm.admin.confirm', params || {}); },

    /* 综合星级 */
    reviewList: function () { return call('review.list', {}); },
    reviewAdd: function (params) { return call('review.add', params); },
    reviewReply: function (params) { return call('review.reply', params); },
    reviewRemove: function (params) { return call('review.remove', params); },
    reviewSetRating: function (rating) { return call('review.setRating', { rating: rating }); },

    /* 上新学习 */
    newProductList: function (params) { return call('newProduct.list', params || {}); },
    newProductSave: function (params) { return call('newProduct.save', params); },
    newProductRemove: function (id) { return call('newProduct.remove', { id: id }); },

    /* 涨薪申请 */
    raiseList: function (params) { return call('raise.list', params || {}); },
    raiseSubmit: function (params) { return call('raise.submit', params); },
    raiseReview: function (params) { return call('raise.review', params); },
    certList: function (staffId) { return call('certificate.list', { staffId: staffId }); },
    certSave: function (params) { return call('certificate.save', params); },
    certDelete: function (id) { return call('certificate.delete', { id: id }); },
    certSummary: function () { return call('certificate.summary', {}); },

    leaveDayStats: function (date) { return call('leave.dayStats', { date: date }); },
    applyLeave: function (params) { return call('leave.apply', params); },
    cancelLeave: function (params) { return call('leave.cancel', params); },
    listLeaves: function (params) { return call('leave.list', params || {}); },
    reviewLeave: function (params) { return call('leave.review', params); },
    manualLeave: function (params) { return call('leave.manual', params); },

    getMyShifts: function (month) { return call('shift.my', { month: month }); },
    applyShift: function (params) { return call('shift.apply', params); },
    cancelShift: function (params) { return call('shift.cancel', params); },
    listShifts: function (params) { return call('shift.list', params || {}); },
    reviewShift: function (params) { return call('shift.review', params); },

    noticeList: function (category, page, pageSize) {
      return call('notice.employee.list', { category: category || '', page: page || '', pageSize: pageSize || '' });
    },
    noticeUnread: function () { return call('notice.unread', {}); },
    noticeGet: function (id) { return call('notice.employee.get', { id: id }); },
    markNoticeRead: function (id) { return call('notice.markRead', { id: id }); },
    staffContacts: function () { return call('staff.contacts', {}); },
    birthdayList: function () { return call('staff.birthdays', {}); },
    messageList: function (params) { return call('message.list', params || {}); },
    messageThreads: function () { return call('message.threads', {}); },
    messageThread: function (params) { return call('message.thread', params); },
    messageUnread: function () { return call('message.unread', {}); },
    messageUnreadList: function () { return call('message.unreadList', {}); },
    messageRead: function (id) { return call('message.read', { id: id }); },
    messageReadAll: function () { return call('message.readAll', {}); },
    sendMessage: function (params) { return call('message.send', params); },
    submitFeedback: function (params) { return call('feedback.submit', params); },
    feedbackThread: function (id) { return call('feedback.thread', { id: id }); },
    replyFeedback: function (params) { return call('feedback.reply', params); },
    adminNoticeList: function (params) { return call('notice.admin.list', params || {}); },
    saveNotice: function (params) { return call('notice.admin.save', params); },
    withdrawNotice: function (id) { return call('notice.admin.withdraw', { id: id }); },
    deleteNotice: function (id) { return call('notice.admin.delete', { id: id }); },
    noticeReaders: function (id) { return call('notice.admin.readers', { id: id }); },

    healthVerifyList: function () { return call('health.verify.list', {}); },
    healthVerifyHistory: function (staffId) { return call('health.verify.history', { staffId: staffId }); },
    healthVerifySave: function (params) { return call('health.verify.save', params); },
    publicHealthList: function () { return call('public.healthList', {}); },
    publicHealthFile: function (staffId) { return call('public.healthFile', { staffId: staffId }); },
    publicHealthMaterial: function (staffId) { return call('public.healthMaterial', { staffId: staffId }); },

    /* ---------- 报销 ---------- */
    reimburseCategories: function () { return call('reimburse.categories', {}); },
    saveReimburseCategory: function (params) { return call('reimburse.category.save', params); },
    myPayees: function () { return call('reimburse.payees', {}); },
    savePayee: function (params) { return call('reimburse.payee.save', params); },
    deletePayee: function (id) { return call('reimburse.payee.delete', { id: id }); },
    setDefaultPayee: function (id) { return call('reimburse.payee.default', { id: id }); },
    myReimbursements: function (params) { return call('reimburse.my', params || {}); },
    getReimbursement: function (id) { return call('reimburse.get', { id: id }); },
    createReimbursement: function (params) { return call('reimburse.create', params); },
    adminReimbursements: function (params) { return call('reimburse.admin.list', params || {}); },
    adminReimbursement: function (id) { return call('reimburse.admin.get', { id: id }); },
    reviewReimbursement: function (params) { return call('reimburse.review', params); },
    payReimbursement: function (id) { return call('reimburse.pay', { id: id }); },

    /* ---------- 任务下发 ---------- */
    taskMyList: function () { return call('task.employee.list', {}); },
    taskSummary: function () { return call('task.employee.summary', {}); },
    taskCompleted: function (params) { return call('task.completed', params || {}); },
    taskOverdue: function (params) { return call('task.employee.overdue', params || {}); },
    submitTask: function (params) { return call('task.employee.submit', params); },
    taskCheckGet: function (params) { return call('task.check.get', params || {}); },
    saveTaskCheckDraft: function (params) { return call('task.check.draftSave', params || {}); },
    submitTaskCheck: function (params) { return call('task.check.submit', params || {}); },
    taskCheckAssignInfo: function (params) { return call('task.check.assignInfo', params || {}); },
    assignTaskCheck: function (params) { return call('task.check.assign', params || {}); },
    adminTaskChecklist: function (templateId) { return call('task.admin.checklist.get', { templateId: templateId }); },
    saveTaskChecklist: function (params) { return call('task.admin.checklist.save', params || {}); },
    assignTask: function (params) { return call('task.employee.assign', params); },
    reassignTask: function (params) { return call('task.reassign', params); },
    adminTaskTemplates: function () { return call('task.admin.templates', {}); },
    saveTaskTemplate: function (params) { return call('task.admin.template.save', params); },
    toggleTaskTemplate: function (id) { return call('task.admin.template.toggle', { id: id }); },
    deleteTaskTemplate: function (id) { return call('task.admin.template.delete', { id: id }); },
    taskKinds: function () { return call('task.kinds', {}); },
    saveTaskKind: function (params) { return call('task.kind.save', params || {}); },
    deleteTaskKind: function (id) { return call('task.kind.delete', { id: id }); },
    quickCreateTask: function (params) { return call('task.quick.create', params || {}); },
    manageCompleteTask: function (params) { return call('task.manage.complete', params || {}); },
    adminTaskInstances: function (params) { return call('task.admin.instances', params || {}); },
    reviewTask: function (params) { return call('task.admin.review', params); },
    adminTaskApprovals: function (params) { return call('task.admin.approvals', params || {}); },
    adminTaskSubtaskApprovals: function (params) { return call('task.admin.subtask.approvals', params || {}); },
    reviewTaskAssignment: function (params) { return call('task.admin.assignment.review', params); },
    adminTaskHistory: function (params) { return call('task.admin.history', params || {}); },
    reviewTaskApproval: function (params) { return call('task.admin.approval.review', params); },
    taskDetail: function (id) { return call('task.admin.detail', { id: id }); },

    /* ---------- 运营提醒（塔塔运营通只读同步） ---------- */
    opsSummary: function () { return call('ops.summary', {}); },
    opsReminders: function (params) { return call('ops.reminders', params || {}); },
    opsReportList: function () { return call('ops.reportList', {}); },
    opsReportGet: function (params) { return call('ops.reportGet', params || {}); },
    opsConfig: function () { return call('ops.config', {}); },
    opsSaveConfig: function (params) { return call('ops.save', params || {}); },
    opsTest: function () { return call('ops.test', {}); },
    opsFeishuTest: function () { return call('ops.feishuTest', {}); },
    opsRun: function () { return call('ops.run', {}); },
    opsLogs: function () { return call('ops.logs', {}); },

    /* ---------- 考勤台账 ---------- */
    getAttendance: function (month) { return call('attendance.list', { month: month }); },

    getShiftStations: function () { return call('shift.stations', {}); },
    getTodayShift: function () { return call('shift.today', {}); },
    getDailyShift: function (staffId, date) { return call('shift.get', { staffId: staffId, date: date }); },
    saveDailyShift: function (payload) { return call('shift.save', payload || {}); },
    saveAttendance: function (params) { return call('attendance.save', params); },
    getAttendanceDetail: function (staffId, month) {
      return call('attendance.detail', { staffId: staffId, month: month });
    },
    myAttendance: function (month) { return call('attendance.my', { month: month }); },
    previewAttendanceImport: function (rows) { return call('attendance.import', { rows: normalizeImportRows(rows), dryRun: 1 }); },
    importAttendanceDaily: function (rows) { return call('attendance.import', { rows: normalizeImportRows(rows) }); },

    /* ---------- 工作台 ---------- */
    getDashboard: function () { return call('dashboard.get', {}); },

    /* ---------- 账号 ---------- */
    listAccounts: function () { return call('accounts.list', {}); },
    createAccount: function (params) { return call('accounts.create', params); },
    toggleAccount: function (accountId) { return call('accounts.toggle', { accountId: accountId }); },
    resetPassword: function (params) { return call('accounts.resetPassword', params); },
    changePassword: function (params) { return call('accounts.changePassword', params); },

    /* ---------- 日志 / 备份 ---------- */
    listAuditLogs: function (filter) { return call('audit.list', filter || {}); },
    writeLog: function (action, target, detail) {
      return call('audit.log', { action: action, target: target, detail: detail });
    },

    backup: function () { return call('backup.export', {}); },
    restore: function (jsonText) { return call('backup.restore', { json: jsonText }); },
    /* 排班表：一次取齐某日全部在职员工、班段、岗位与低峰任务字典 */
    getShiftBoard: function (date) { return call('shift.board', { date: date || '' }); },

    /* 清空某员工某日全部班段（保持 daily_shifts 两段结构，不新增表） */
    clearDailyShift: function (payload) { return call('shift.clear', payload || {}); },

    clearDemo: function () { return call('data.clear', {}); },
    resetData: function () { return call('data.reset', {}); },

    /* ---------- 辅助（与旧接口保持同名） ---------- */
    settings: function () { return Store.settings(); },
    storeInfo: function () { return Store.storeInfo(); },
    session: function () { return Auth.current(); }
  };

  function roleLabel(role) {
    return { staff: '员工', admin: '管理组', superadmin: '超级管理员', guest: '访客' }[role] || role;
  }

  Api.roleLabel = roleLabel;
  Api.calcSalary = calcSalary;
  Api.gradeOf = gradeOf;
  Api.expiryInfo = expiryInfo;
  /* 页面可显式使用的只读短缓存与失效入口 */
  Api.cached = cached;
  Api.invalidate = function (prefix) { U.cache.invalidate(prefix); };

  global.api = Api;
})(window);
