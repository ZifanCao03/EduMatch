const db = wx.cloud.database()
const app = getApp()

/* 联想输入数据源 */
const SCHOOL_LIST = [
  '北京大学', '清华大学', '复旦大学', '上海交通大学', '浙江大学',
  '南京大学', '中国科学技术大学', '哈尔滨工业大学', '西安交通大学', '武汉大学',
  '华中科技大学', '中山大学', '四川大学', '南开大学', '天津大学',
  '东南大学', '北京航空航天大学', '北京师范大学', '同济大学', '中国人民大学',
  '吉林大学', '厦门大学', '山东大学', '中南大学', '大连理工大学',
  '西北工业大学', '华南理工大学', '电子科技大学', '湖南大学', '重庆大学',
  '北京理工大学', '中国农业大学', '华东师范大学', '兰州大学', '上海大学',
  '郑州大学', '苏州大学', '南京师范大学', '华中师范大学', '武汉理工大学',
  '北京科技大学', '北京交通大学', '西南交通大学', '暨南大学', '南京航空航天大学',
  '南京理工大学', '西安电子科技大学', '北京邮电大学', '中国海洋大学', '东北大学'
]

const MAJOR_LIST = [
  '计算机科学与技术', '软件工程', '人工智能', '数据科学与大数据技术', '电子信息工程',
  '通信工程', '自动化', '电气工程及其自动化', '机械工程', '土木工程',
  '建筑学', '数学与应用数学', '物理学', '化学', '生物科学',
  '临床医学', '药学', '护理学', '经济学', '金融学',
  '会计学', '工商管理', '市场营销', '法学', '英语',
  '汉语言文学', '历史学', '哲学', '心理学', '教育学',
  '新闻传播学', '社会学', '政治学与行政学', '国际关系', '环境工程',
  '材料科学与工程', '能源与动力工程', '测控技术与仪器', '工业设计', '视觉传达设计',
  '音乐学', '体育教育', '地理科学', '统计学', '信息管理与信息系统',
  '电子商务', '人力资源管理', '旅游管理', '物流管理', '行政管理'
]

Page({
  data: {
    /* ====== 导航栏 ====== */
    statusBarHeight: 20,

    /* ====== Section 1: 基本信息 ====== */
    form: {
      name: '',
      school: '',
      major: '',
      grade: '',
      /* 求职意向 */
      max_commute: 30,
      min_price: 80
    },

    /* 学校 & 专业联想输入 */
    schoolSuggestions: [],
    majorSuggestions: [],
    showSchoolSuggestions: false,
    showMajorSuggestions: false,

    /* 教学能力 — 年级+科目组合 */
    gradeOptions: ['小学', '初中', '高中'],
    subjectOptions: ['数学', '英语', '物理', '化学', '语文', '生物'],
    teachingItems: [
      { grade: '', subject: '' },
      { grade: '', subject: '' }
    ],

    /* 教学特色标签 — selected 布尔值，模板直接用 item.selected */
    traitTags: [
      { name: '擅长培优', selected: false, isCustom: false },
      { name: '提分快', selected: false, isCustom: false },
      { name: '有耐心', selected: false, isCustom: false },
      { name: '幽默风趣', selected: false, isCustom: false },
      { name: '严格管理', selected: false, isCustom: false }
    ],

    /* 自定义标签输入 */
    customTraitInput: '',
    showCustomInput: false,
    deletingTag: '',

    /* ====== Section 3: 位置 ====== */
    location: {
      name: '',
      address: '',
      latitude: 0,
      longitude: 0
    },

    /* ====== 授课时间 Grid ====== */
    weekdayKeys: ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'],
    weekdayLabels: ['周一', '周二', '周三', '周四', '周五', '周六', '周日'],
    timeSlotKeys: ['morning', 'afternoon', 'evening'],
    timeSlotLabels: {
      morning: '上午',
      afternoon: '下午',
      evening: '晚上'
    },
    /* 可用时间：二维结构 dayKey -> { slotKey: bool } */
    available_times: {
      mon: { morning: false, afternoon: false, evening: false },
      tue: { morning: false, afternoon: false, evening: false },
      wed: { morning: false, afternoon: false, evening: false },
      thu: { morning: false, afternoon: false, evening: false },
      fri: { morning: false, afternoon: false, evening: false },
      sat: { morning: false, afternoon: false, evening: false },
      sun: { morning: false, afternoon: false, evening: false }
    },

    /* ====== 用户ID（编辑模式） ====== */
    userId: '',

    /* ====== UI 状态 ====== */
    submitting: false
  },

  onLoad() {
    /* 获取状态栏高度 */
    const sysInfo = wx.getSystemInfoSync()
    this.setData({ statusBarHeight: sysInfo.statusBarHeight })

    /* 预填已有数据 */
    this.prefillData()
  },

  /* ========== 预填：从 globalData / 缓存 / 云端 加载 ========== */
  prefillData() {
    /* 1. 尝试从 app.globalData.profile 获取 */
    const profile = app.globalData.profile
    if (profile) {
      this.applyProfile(profile)
      return
    }

    /* 2. 尝试从 app.globalData.userInfo */
    const userInfo = app.globalData.userInfo
    if (userInfo) {
      this.applyProfile(userInfo)
      return
    }

    /* 3. 尝试从本地缓存 */
    const cached = wx.getStorageSync('userInfo')
    if (cached && cached._id) {
      this.applyProfile(cached)
      return
    }

    /* 4. 从云端重新拉取 */
    const openid = app.globalData.openid
    if (openid) {
      this.loadFromCloud()
    }
  },

  /* 从云端加载当前用户数据 */
  loadFromCloud() {
    wx.showLoading({ title: '加载中...', mask: true })
    db.collection('users')
      .where({ _openid: app.globalData.openid, role: 'student' })
      .get()
      .then(res => {
        wx.hideLoading()
        if (res.data.length > 0) {
          this.applyProfile(res.data[0])
        }
      })
      .catch(err => {
        wx.hideLoading()
        console.error('加载用户数据失败：', err)
      })
  },

  /* 将用户数据注入表单 */
  applyProfile(user) {
    const form = { ...this.data.form }
    form.name = user.name || user.nickname || ''
    form.school = user.school || user.school_major || ''
    form.major = user.major || ''
    form.grade = user.grade || ''
    form.max_commute = user.max_commute || user.commute_minutes || 30
    form.min_price = user.min_price || 80

    /* 教学组合：优先 teachingItems，兼容旧字段 teach_subjects / teach_grades */
    let teachingItems = user.teachingItems
    if (!teachingItems || !Array.isArray(teachingItems) || teachingItems.length === 0) {
      const oldSubjects = user.teach_subjects || []
      const oldGrades = user.teach_grades || []
      if (oldSubjects.length && oldGrades.length) {
        teachingItems = oldSubjects.map(s => ({ grade: oldGrades[0] || '', subject: s }))
      }
    }
    if (!teachingItems || teachingItems.length === 0) {
      teachingItems = [
        { grade: '', subject: '' },
        { grade: '', subject: '' }
      ]
    }

    /* 特色标签 */
    const teachingTraits = user.teaching_traits || []
    const customTraits = user.custom_traits || []
    let traitTags = this.data.traitTags.map(t => ({
      ...t, selected: teachingTraits.includes(t.name)
    }))
    customTraits.forEach(name => {
      if (!traitTags.find(t => t.name === name)) {
        traitTags.push({ name, selected: teachingTraits.includes(name), isCustom: true })
      }
    })

    /* 位置 */
    let location = { ...this.data.location }
    if (user.location) {
      location.name = user.location.name || ''
      location.address = user.location.address || ''
      if (user.location.coordinates && user.location.coordinates.length === 2) {
        location.longitude = user.location.coordinates[0]
        location.latitude = user.location.coordinates[1]
      }
    }

    /* 可用时间 */
    let available_times = { ...this.data.available_times }
    if (user.available_times) {
      if (Array.isArray(user.available_times)) {
        available_times = { ...this.data.available_times }
        user.available_times.forEach(key => {
          const parts = key.split('_')
          if (parts.length === 2) {
            const day = parts[0]
            const slot = parts[1]
            if (available_times[day] !== undefined) {
              available_times[day][slot] = true
            }
          }
        })
      } else if (typeof user.available_times === 'object') {
        Object.keys(user.available_times).forEach(day => {
          if (available_times[day]) {
            Object.keys(user.available_times[day]).forEach(slot => {
              if (available_times[day][slot] !== undefined) {
                available_times[day][slot] = !!user.available_times[day][slot]
              }
            })
          }
        })
      }
    }

    this.setData({
      userId: user._id || '',
      form,
      teachingItems,
      traitTags,
      location,
      available_times
    })
  },

  /* ========== 导航 ========== */
  onBack() {
    wx.navigateBack()
  },

  /* ========== 表单文本输入 ========== */
  onFieldInput(e) {
    const field = e.currentTarget.dataset.field
    this.setData({ [`form.${field}`]: e.detail.value })
  },

  /* ========== 联想输入 ========== */
  /* 学校联想 */
  onSchoolInput(e) {
    const value = e.detail.value
    this.setData({ 'form.school': value })
    const kw = value.trim()
    const suggestions = kw ? SCHOOL_LIST.filter(s => s.includes(kw)).slice(0, 8) : []
    this.setData({
      schoolSuggestions: suggestions,
      showSchoolSuggestions: suggestions.length > 0
    })
  },

  onSelectSchoolSuggestion(e) {
    const value = e.currentTarget.dataset.value
    this.setData({
      'form.school': value,
      showSchoolSuggestions: false,
      schoolSuggestions: []
    })
  },

  onBlurSchool() {
    /* 延迟关闭，让点击事件先触发 */
    setTimeout(() => {
      this.setData({ showSchoolSuggestions: false, schoolSuggestions: [] })
    }, 200)
  },

  /* 专业联想 */
  onMajorInput(e) {
    const value = e.detail.value
    this.setData({ 'form.major': value })
    const kw = value.trim()
    const suggestions = kw ? MAJOR_LIST.filter(s => s.includes(kw)).slice(0, 8) : []
    this.setData({
      majorSuggestions: suggestions,
      showMajorSuggestions: suggestions.length > 0
    })
  },

  onSelectMajorSuggestion(e) {
    const value = e.currentTarget.dataset.value
    this.setData({
      'form.major': value,
      showMajorSuggestions: false,
      majorSuggestions: []
    })
  },

  onBlurMajor() {
    setTimeout(() => {
      this.setData({ showMajorSuggestions: false, majorSuggestions: [] })
    }, 200)
  },

  /* ========== 教学组合 — 年级+科目 ========== */
  onSetTeachingGrade(e) {
    const row = e.currentTarget.dataset.row
    const value = e.currentTarget.dataset.value
    this.setData({ [`teachingItems[${row}].grade`]: value })
  },

  onSetTeachingSubject(e) {
    const row = e.currentTarget.dataset.row
    const value = e.currentTarget.dataset.value
    this.setData({ [`teachingItems[${row}].subject`]: value })
  },

  onAddTeachingItem() {
    const items = [...this.data.teachingItems, { grade: '', subject: '' }]
    this.setData({ teachingItems: items })
  },

  onRemoveTeachingItem(e) {
    const idx = e.currentTarget.dataset.index
    const items = this.data.teachingItems.filter((_, i) => i !== idx)
    if (items.length === 0) {
      items.push({ grade: '', subject: '' })
    }
    this.setData({ teachingItems: items })
  },

  /* ========== 教学特色标签切换 ========== */
  onToggleTrait(e) {
    const idx = e.currentTarget.dataset.index
    const tag = this.data.traitTags[idx]
    /* 若当前标签处于删除模式，点击仅退出删除模式，不切换选中 */
    if (this.data.deletingTag === tag.name) {
      this.setData({ deletingTag: '' })
      return
    }
    /* 清除任何其他标签的删除模式 */
    if (this.data.deletingTag) {
      this.setData({ deletingTag: '' })
    }
    const key = `traitTags[${idx}].selected`
    this.setData({ [key]: !tag.selected })
  },

  /* ========== 自定义标签输入 ========== */
  onTraitInput(e) {
    this.setData({ customTraitInput: e.detail.value })
  },

  /* 显示/隐藏自定义标签输入 */
  onShowCustomInput() {
    this.setData({ showCustomInput: true, deletingTag: '' })
  },

  onHideCustomInput() {
    this.setData({ showCustomInput: false, customTraitInput: '' })
  },

  /* 添加自定义标签 → 加入 traitTags，自动选中 */
  onAddCustomTrait() {
    const val = this.data.customTraitInput.trim()
    if (!val) return
    if (val.length > 5) {
      wx.showToast({ title: '标签最多5个字', icon: 'none' })
      return
    }
    /* 与已有标签（预设 + 自定义）去重 */
    if (this.data.traitTags.find(t => t.name === val)) {
      wx.showToast({ title: '标签已存在', icon: 'none' })
      return
    }
    const traitTags = [...this.data.traitTags, { name: val, selected: true, isCustom: true }]
    this.setData({
      traitTags,
      customTraitInput: '',
      showCustomInput: false
    })
  },

  /* 长按自定义标签 → 显示删除按钮（仅限 isCustom 标签） */
  onLongPressCustomTag(e) {
    const idx = e.currentTarget.dataset.index
    const tag = this.data.traitTags[idx]
    if (!tag || !tag.isCustom) return
    this.setData({ deletingTag: this.data.deletingTag === tag.name ? '' : tag.name })
  },

  /* 删除自定义标签 → 从 traitTags 移除 */
  onRemoveCustomTrait(e) {
    const idx = e.currentTarget.dataset.index
    const traitTags = this.data.traitTags.filter((t, i) => !(t.isCustom && i === idx))
    this.setData({ traitTags, deletingTag: '' })
  },

  /* ========== 位置选择 ========== */
  onChooseLocation() {
    wx.chooseLocation({
      success: (res) => {
        this.setData({
          location: {
            name: res.name || '',
            address: res.address || '',
            latitude: res.latitude,
            longitude: res.longitude
          }
        })
      },
      fail: (err) => {
        if (err.errMsg.indexOf('auth deny') > -1) {
          wx.showModal({
            title: '需要位置权限',
            content: '请在设置中允许获取地理位置',
            confirmText: '去设置',
            success: (r) => { if (r.confirm) wx.openSetting() }
          })
        }
      }
    })
  },

  /* ========== 通勤时间 slider ========== */
  onCommuteSliderChange(e) {
    this.setData({ 'form.max_commute': e.detail.value })
  },

  /* ========== 时薪 slider ========== */
  onPriceSliderChange(e) {
    this.setData({ 'form.min_price': e.detail.value })
  },

  /* ========== 可授课时间切换 ========== */
  onToggleTimeSlot(e) {
    const day = e.currentTarget.dataset.day
    const slot = e.currentTarget.dataset.slot
    const available_times = { ...this.data.available_times }
    available_times[day][slot] = !available_times[day][slot]
    this.setData({ available_times })
  },

  /* ========== 序列化可用时间为字符串数组 ========== */
  serializeAvailableTimes() {
    const arr = []
    const { weekdayKeys, timeSlotKeys, available_times } = this.data
    weekdayKeys.forEach(day => {
      timeSlotKeys.forEach(slot => {
        if (available_times[day][slot]) {
          arr.push(`${day}_${slot}`)
        }
      })
    })
    return arr
  },

  /* ========== 校验 ========== */
  validate() {
    const { form, location, teachingItems } = this.data
    if (!form.name.trim()) {
      wx.showToast({ title: '请输入姓名', icon: 'none' })
      return false
    }
    if (!form.school.trim()) {
      wx.showToast({ title: '请输入学校', icon: 'none' })
      return false
    }
    if (!form.major.trim()) {
      wx.showToast({ title: '请输入专业', icon: 'none' })
      return false
    }
    if (!form.grade.trim()) {
      wx.showToast({ title: '请输入年级', icon: 'none' })
      return false
    }
    /* 至少一组填写完整的年级+科目 */
    const validItems = teachingItems.filter(ti => ti.grade && ti.subject)
    if (validItems.length === 0) {
      wx.showToast({ title: '请至少完整填写一组年级+科目', icon: 'none' })
      return false
    }
    if (!location.latitude || !location.longitude) {
      wx.showToast({ title: '请选择常驻地址', icon: 'none' })
      return false
    }
    return true
  },

  /* ========== 保存 ========== */
  onSave() {
    if (!this.validate()) return
    if (this.data.submitting) return

    this.setData({ submitting: true })
    wx.showLoading({ title: '保存中...', mask: true })

    const { form, location, userId, teachingItems, traitTags } = this.data
    const availableTimesSerialized = this.serializeAvailableTimes()

    /* 只保留填写完整的组合 */
    const validItems = teachingItems.filter(ti => ti.grade && ti.subject)
    const teaching_traits = traitTags.filter(t => t.selected).map(t => t.name)
    const custom_traits = traitTags.filter(t => t.isCustom).map(t => t.name)

    /* 构造保存数据 */
    const userData = {
      name: form.name.trim(),
      nickname: form.name.trim(),
      school: form.school.trim(),
      school_major: form.school.trim(),
      major: form.major.trim(),
      grade: form.grade.trim(),
      teachingItems: validItems,
      teach_subjects: validItems.map(ti => ti.subject),
      teach_grades: [...new Set(validItems.map(ti => ti.grade))],
      teaching_traits,
      custom_traits,
      max_commute: form.max_commute,
      commute_minutes: form.max_commute,
      min_price: form.min_price,
      available_times: availableTimesSerialized,
      location: {
        name: location.name || '',
        address: location.address || '',
        type: 'Point',
        coordinates: [location.longitude, location.latitude]
      },
      updated_at: new Date()
    }

    /* 编辑模式：更新已有文档；新建模式：新增文档 */
    const savePromise = userId
      ? db.collection('users').doc(userId).update({ data: userData })
      : db.collection('users').add({ data: { ...userData, role: 'student', created_at: new Date() } })

    savePromise
      .then(() => {
        wx.hideLoading()
        wx.showToast({ title: '保存成功', icon: 'success', duration: 1500 })

        /* 更新 app.globalData */
        const merged = { ...userData }
        merged._id = userId
        app.globalData.profile = merged
        app.globalData.userInfo = merged

        /* 更新本地缓存 */
        wx.setStorageSync('userInfo', merged)

        /* 延迟返回上一页 */
        setTimeout(() => {
          wx.navigateBack()
        }, 1500)
      })
      .catch(err => {
        wx.hideLoading()
        this.setData({ submitting: false })
        console.error('保存失败：', err)
        wx.showModal({
          title: '保存失败',
          content: err.errMsg || '请稍后重试',
          showCancel: false
        })
      })
  }
})
