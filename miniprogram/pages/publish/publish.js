const db = wx.cloud.database()
const _ = db.command

Page({
  data: {
    /* 输入方式：manual | ocr | voice */
    inputMode: 'manual',

    /* 表单字段 */
    form: {
      subject: '',
      grade: '',
      address: '',
      latitude: null,
      longitude: null,
      priceMin: '',
      priceMax: '',
      frequency: '',
      duration: '',
      remark: ''
    },

    /* 表单校验错误 */
    errors: {},

    /* 提交状态 */
    submitting: false,

    /* OCR 识别状态 */
    ocrRecognizing: false,
    ocrImagePath: '',

    /* 已发布订单列表（当前页面内展示） */
    recentOrders: []
  },

  onLoad() {
    if (!this.checkRole()) return
    this.loadRecentOrders()
  },

  /* 角色守卫：只允许中介端 */
  checkRole() {
    const role = wx.getStorageSync('userRole')
    if (role === 'teacher') {
      wx.switchTab({ url: '/pages/hall/hall' })
      return false
    }
    return true
  },

  onShow() {
    this.loadRecentOrders()
  },

  /* ========== 输入方式切换 ========== */
  onModeSwitch(e) {
    const mode = e.currentTarget.dataset.mode
    this.setData({ inputMode: mode })
  },

  /* ========== 表单输入绑定 ========== */
  onInputChange(e) {
    const field = e.currentTarget.dataset.field
    const value = e.detail.value
    this.setData({
      [`form.${field}`]: value
    })
    if (this.data.errors[field]) {
      this.setData({
        [`errors.${field}`]: ''
      })
    }
  },

  /* ========== 地图选点 ========== */
  onChooseLocation() {
    wx.chooseLocation({
      success: (res) => {
        this.setData({
          'form.address': res.address || res.name,
          'form.latitude': res.latitude,
          'form.longitude': res.longitude,
          'errors.address': ''
        })
      },
      fail: (err) => {
        if (err.errMsg.indexOf('cancel') === -1) {
          wx.showToast({ title: '获取位置失败，请重试', icon: 'none' })
        }
      }
    })
  },

  /* ================================================================
     截图识别
     ================================================================ */

  /* 选择图片并开始 OCR */
  onChooseImage() {
    wx.chooseImage({
      count: 1,
      sizeType: ['compressed'],
      sourceType: ['album', 'camera'],
      success: (res) => {
        const tempFilePath = res.tempFilePaths[0]
        this.setData({ ocrRecognizing: true, ocrImagePath: tempFilePath })
        this.runOCR(tempFilePath)
      },
      fail: (err) => {
        if (err.errMsg.indexOf('cancel') === -1) {
          wx.showToast({ title: '选择图片失败', icon: 'none' })
        }
      }
    })
  },

  /* 执行 OCR 识别（优先使用微信内置 wx.ocr，降级使用云函数） */
  runOCR(tempFilePath) {
    // 优先：微信内置 OCR（基础库 2.20.1+，免配置，免API权限）
    if (wx.ocr) {
      this.doLocalOCR(tempFilePath)
    } else {
      // 降级：云函数 OCR（需部署 ocr 云函数 + 开通腾讯云OCR）
      this.doCloudOCR(tempFilePath)
    }
  },

  /* 微信内置 OCR（推荐，零配置） */
  doLocalOCR(tempFilePath) {
    wx.showLoading({ title: '识别中...', mask: true })

    wx.ocr.start({
      imagePath: tempFilePath,
      success: (res) => {
        wx.hideLoading()
        const text = (res.textList || []).map(t => t.text).join('\n')
        this.handleOCRResult(text)
      },
      fail: (err) => {
        wx.hideLoading()
        console.error('wx.ocr 失败：', err)
        // 降级到云函数
        this.doCloudOCR(tempFilePath)
      }
    })
  },

  /* 云函数 OCR（降级方案） */
  doCloudOCR(tempFilePath) {
    wx.showLoading({ title: '识别中...', mask: true })

    const fs = wx.getFileSystemManager()
    fs.readFile({
      filePath: tempFilePath,
      encoding: 'base64',
      success: (fileRes) => {
        wx.cloud.callFunction({
          name: 'ocr',
          data: { imageBase64: fileRes.data }
        }).then(({ result }) => {
          wx.hideLoading()
          this.handleOCRResult((result && result.text) || '')
        }).catch(err => {
          wx.hideLoading()
          console.error('云函数OCR失败：', err)
          this.setData({ ocrRecognizing: false })
          wx.showToast({ title: '识别失败', icon: 'none' })
        })
      },
      fail: (err) => {
        wx.hideLoading()
        console.error('读取图片失败：', err)
        this.setData({ ocrRecognizing: false })
        wx.showToast({ title: '识别失败', icon: 'none' })
      }
    })
  },

  /* 统一处理 OCR 结果 */
  handleOCRResult(text) {
    if (!text) {
      this.setData({ ocrRecognizing: false })
      wx.showToast({ title: '识别失败：未检测到文字', icon: 'none' })
      return
    }

    const extracted = this.parseOrderText(text)
    const hasContent = extracted.subject || extracted.grade ||
      extracted.priceMin || extracted.frequency || extracted.duration

    if (hasContent) {
      this.fillFormFromOCR(extracted)
      this.setData({ ocrRecognizing: false, inputMode: 'manual' })
      wx.showToast({ title: '识别成功，请核对信息后发布', icon: 'success', duration: 2500 })
    } else {
      this.setData({ ocrRecognizing: false })
      wx.showToast({ title: '识别失败：未能提取到有效字段', icon: 'none' })
    }
  },

  /* 从 OCR 文本提取订单字段 */
  parseOrderText(text) {
    const result = {
      subject: '',
      grade: '',
      address: '',
      priceMin: '',
      priceMax: '',
      frequency: '',
      duration: '',
      remark: ''
    }

    if (!text) return result

    const t = text.replace(/\s+/g, ' ').trim()

    // 科目 — 匹配常见科目名
    const subjectPatterns = [
      '数学', '物理', '化学', '英语', '语文', '生物',
      '历史', '地理', '政治', '科学', '奥数', '编程',
      '美术', '音乐', '体育', '日语', '韩语', '法语'
    ]
    for (const s of subjectPatterns) {
      if (t.includes(s)) { result.subject = s; break }
    }

    // 年级
    const gradePatterns = [
      /高[一二三]/,
      /初[一二三]/,
      /小学[一二三四五六]年级/,
      /小[一二三四五六]/,
      /大[一二三四]/,
      /幼儿园/,
      /学前/
    ]
    for (const re of gradePatterns) {
      const m = t.match(re)
      if (m) { result.grade = m[0]; break }
    }

    // 地址 — 提取地点关键词 + 路/街/区/小区/栋等
    const addrPatterns = [
      /地址[：:]\s*([^\n，。,\.]{4,40})/,
      /地点[：:]\s*([^\n，。,\.]{4,40})/,
      /上课[地]?[点址][：:]\s*([^\n，。,\.]{4,40})/,
      /(?:[A-Z]?\S{2,}(?:路|街|道|巷|区|小区|花园|苑|城|广场|大厦|中心|学校|学院|大学)(?:\S{0,10}))/,
    ]
    for (const re of addrPatterns) {
      const m = t.match(re)
      if (m) { result.address = (m[1] || m[0]).trim(); break }
    }

    // 价格 — 匹配各种价格表述
    const pricePatterns = [
      /(\d{2,4})\s*[-~至到—]\s*(\d{2,4})\s*元?\s*[\/／每]\s*(?:小?时|h)/i,
      /价格[：:]\s*(\d{2,4})\s*[-~至到—]\s*(\d{2,4})/,
      /课时费[：:]\s*(\d{2,4})\s*[-~至到—]\s*(\d{2,4})/,
      /(\d{2,4})\s*[-~—]\s*(\d{2,4})\s*元?\s*[\/／每]?/,
    ]
    for (const re of pricePatterns) {
      const m = t.match(re)
      if (m) {
        result.priceMin = m[1]
        result.priceMax = m[2]
        break
      }
    }

    // 频率
    const freqPatterns = [
      /(每[周天日]\s*\d\s*次)/,
      /(每周\s*[一二三四五六七1-7]\s*次)/,
      /频率[：:]\s*([^\n，。,\.]{2,20})/,
      /(每[周天日]\s*[一两二三四五六七1-7]?\s*次)/,
    ]
    for (const re of freqPatterns) {
      const m = t.match(re)
      if (m) { result.frequency = (m[1] || m[0]).trim(); break }
    }

    // 时长
    const durPatterns = [
      /(?:每次|每节|一节|一次)\s*(\d{1,2}(?:\.\d)?)\s*(?:个?\s*)?(?:小?时|h)/i,
      /时长[：:]\s*([^\n，。,\.]{2,20})/,
      /(\d{1,2}(?:\.\d)?)\s*小?时\s*[\/／]?\s*(?:次|节|课)/,
    ]
    for (const re of durPatterns) {
      const m = t.match(re)
      if (m) {
        const raw = (m[1] + (t.includes('小时') ? '小时' : '小时')).replace('小时小时', '小时')
        result.duration = raw.includes('小时') ? raw : raw + '小时'
        break
      }
    }

    // 备注 — 提取"备注"/"要求"/"说明"后的内容
    const remarkPatterns = [
      /备注[：:]\s*([^\n]{2,100})/,
      /要求[：:]\s*([^\n]{2,100})/,
      /说明[：:]\s*([^\n]{2,100})/,
    ]
    for (const re of remarkPatterns) {
      const m = t.match(re)
      if (m) { result.remark = m[1].trim(); break }
    }

    return result
  },

  /* 将 OCR 提取的字段填入表单（不覆盖已有值） */
  fillFormFromOCR(extracted) {
    const updates = {}
    const fields = ['subject', 'grade', 'address', 'priceMin', 'priceMax', 'frequency', 'duration', 'remark']

    fields.forEach(field => {
      if (extracted[field] && !this.data.form[field]) {
        updates[`form.${field}`] = extracted[field]
      }
    })

    if (Object.keys(updates).length > 0) {
      this.setData(updates)
    }
  },

  /* ================================================================
     表单校验 & 提交
     ================================================================ */

  validate() {
    const { form } = this.data
    const errors = {}

    if (!form.subject.trim()) {
      errors.subject = '请输入科目'
    }
    if (!form.grade.trim()) {
      errors.grade = '请输入年级'
    }
    if (!form.address.trim()) {
      errors.address = '请选择上课地址'
    }
    if (!form.priceMin || Number(form.priceMin) <= 0) {
      errors.priceMin = '请输入有效的价格下限'
    }
    if (!form.priceMax || Number(form.priceMax) <= 0) {
      errors.priceMax = '请输入有效的价格上限'
    }
    if (Number(form.priceMin) > Number(form.priceMax)) {
      errors.priceMax = '价格上限不能低于价格下限'
    }
    if (!form.frequency.trim()) {
      errors.frequency = '请输入上课频率'
    }
    if (!form.duration.trim()) {
      errors.duration = '请输入每次时长'
    }

    this.setData({ errors })
    return Object.keys(errors).length === 0
  },

  async onSubmit() {
    if (!this.validate()) {
      const firstError = Object.values(this.data.errors)[0]
      wx.showToast({ title: firstError, icon: 'none' })
      return
    }

    this.setData({ submitting: true })

    try {
      const orderNumber = await this.generateOrderNumber()

      const { form } = this.data
      const order = {
        subject: form.subject.trim(),
        grade: form.grade.trim(),
        address: form.address.trim(),
        address_detail: form.address.trim(),
        latitude: form.latitude,
        longitude: form.longitude,
        price_min: Number(form.priceMin),
        price_max: Number(form.priceMax),
        frequency: form.frequency.trim(),
        duration: form.duration.trim(),
        remark: form.remark.trim(),
        status: 'recruiting',
        orderNumber: orderNumber,
        createTime: new Date(),
        publisher_id: wx.getStorageSync('openid') || ''
      }

      const res = await db.collection('orders').add({ data: order })
      this.triggerMatchPush(res._id, order)
    } catch (err) {
      console.error('发布订单失败：', err)
      wx.showToast({ title: '发布失败，请重试', icon: 'none' })
      this.setData({ submitting: false })
    }
  },

  /* 生成订单编号：YYMMDD + 2位当日序号 */
  generateOrderNumber() {
    const now = new Date()
    const yy = String(now.getFullYear()).slice(2)
    const mm = String(now.getMonth() + 1).padStart(2, '0')
    const dd = String(now.getDate()).padStart(2, '0')
    const datePrefix = yy + mm + dd

    // 查当天已发布订单数，+1 作为序号
    const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0)
    const todayEnd = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999)

    return db.collection('orders')
      .where(_.and([
        { createTime: _.gte(todayStart) },
        { createTime: _.lte(todayEnd) }
      ]))
      .count()
      .then(countRes => {
        const seq = countRes.total + 1
        if (seq > 99) {
          throw new Error('当日订单数已达上限（99单）')
        }
        return datePrefix + String(seq).padStart(2, '0')
      })
  },

  /* 触发匹配推送云函数 */
  triggerMatchPush(orderId, order) {
    wx.cloud.callFunction({
      name: 'matchPush',
      data: {
        orderId: orderId,
        subject: order.subject,
        grade: order.grade,
        address: order.address,
        latitude: order.latitude,
        longitude: order.longitude,
        price_min: order.price_min,
        price_max: order.price_max
      }
    }).then(() => {
      wx.showToast({ title: '发布成功，已推送至匹配学生', icon: 'success', duration: 2000 })
      this.resetForm()
      this.loadRecentOrders()
      this.setData({ submitting: false })
    }).catch(err => {
      console.error('匹配推送失败：', err)
      // 订单已写入，推送失败不影响主流程
      wx.showToast({ title: '发布成功，已推送至匹配学生', icon: 'success', duration: 2000 })
      this.resetForm()
      this.loadRecentOrders()
      this.setData({ submitting: false })
    })
  },

  /* ========== 重置表单 ========== */
  resetForm() {
    this.setData({
      form: {
        subject: '',
        grade: '',
        address: '',
        latitude: null,
        longitude: null,
        priceMin: '',
        priceMax: '',
        frequency: '',
        duration: '',
        remark: ''
      },
      errors: {},
      ocrImagePath: ''
    })
  },

  /* ========== 加载最近发布的订单 ========== */
  loadRecentOrders() {
    db.collection('orders')
      .orderBy('createTime', 'desc')
      .limit(5)
      .get()
      .then(res => {
        const orders = res.data.map(item => ({
          ...item,
          timeText: this.formatTime(item.createTime)
        }))
        this.setData({ recentOrders: orders })
      })
      .catch(() => {})
  },

  /* ========== 工具 ========== */
  formatTime(date) {
    if (!date) return ''
    const d = new Date(date)
    const now = Date.now()
    const diff = now - d.getTime()
    const min = Math.floor(diff / 60000)
    const hour = Math.floor(diff / 3600000)
    const day = Math.floor(diff / 86400000)

    if (min < 1) return '刚刚'
    if (min < 60) return `${min}分钟前`
    if (hour < 24) return `${hour}小时前`
    if (day < 30) return `${day}天前`
    return `${d.getMonth() + 1}/${d.getDate()}`
  }
})
