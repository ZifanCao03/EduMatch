const db = wx.cloud.database()

Page({
  data: {
    avatarUrl: '',
    nickName: '',

    form: {
      nickname: '',
      phone: '',
      commute_minutes: '',
      service_area: []
    },

    location: {
      name: '',
      address: '',
      latitude: 0,
      longitude: 0
    },

    /* ====== 授课信息 ====== */
    teachingList: [
      { grade: '', subjects: [], hourlyRate: '' },
      { grade: '', subjects: [], hourlyRate: '' }
    ],

    subjectOptions: ['数学', '物理', '化学', '英语', '语文', '生物', '历史', '地理', '政治', '其他'],
    gradeOptions: ['小学', '初一', '初二', '初三', '高一', '高二', '高三'],

    /* ====== 科目弹窗 ====== */
    showSubjectPicker: false,
    editingTi: -1,
    tempSubjects: [],
    customSubjectsInTemp: [],
    showCustomDialog: false,
    customDialogValue: '',

    /* ====== 编辑模式 ====== */
    editMode: false,
    userId: '',

    submitting: false
  },

  onLoad(options) {
    // 检查是否为编辑模式
    if (options.editMode === '1') {
      this.setData({ editMode: true, userId: options.userId || '' })
      wx.setNavigationBarTitle({ title: '编辑个人信息' })

      // 尝试从云端加载最新数据
      if (options.userId) {
        this.loadFromCloud(options.userId)
        return
      }
    }

    // 从缓存预填
    this.prefillFromCache()

    const role = wx.getStorageSync('userRole')
    if (!role) {
      wx.showToast({ title: '请先选择身份', icon: 'none' })
      setTimeout(() => wx.redirectTo({ url: '/pages/role-select/role-select' }), 1500)
    }
  },

  /* 从云端加载用户数据 */
  loadFromCloud(userId) {
    wx.showLoading({ title: '加载中...', mask: true })
    db.collection('users').doc(userId).get()
      .then(res => {
        wx.hideLoading()
        const user = res.data
        if (!user) { this.prefillFromCache(); return }

        const cached = wx.getStorageSync('userInfo') || {}
        this.setData({
          avatarUrl: user.avatarUrl || cached.avatarUrl || '',
          nickName: user.nickname || user.nickName || '',
          'form.nickname': user.nickname || user.nickName || '',
          'form.phone': user.phone || '',
          'form.commute_minutes': String(user.commute_minutes || ''),
          'form.service_area': user.service_area || [],
          teachingList: (user.teaching_list && user.teaching_list.length)
            ? user.teaching_list
            : (user.teachingList && user.teachingList.length)
              ? user.teachingList
              : this.data.teachingList
        })

        if (user.location && user.location.coordinates) {
          this.setData({
            location: {
              name: user.location.name || '',
              address: user.location.address || '',
              latitude: user.location.coordinates[1] || 0,
              longitude: user.location.coordinates[0] || 0
            }
          })
        }
      })
      .catch(err => {
        wx.hideLoading()
        console.error('加载用户数据失败：', err)
        this.prefillFromCache()
      })
  },

  /* 从本地缓存预填 */
  prefillFromCache() {
    const userInfo = wx.getStorageSync('userInfo') || {}
    if (userInfo.avatarUrl) {
      this.setData({ avatarUrl: userInfo.avatarUrl })
    }
    if (userInfo.nickName) {
      this.setData({
        nickName: userInfo.nickName,
        'form.nickname': userInfo.nickName
      })
    }

    if (userInfo.teachingList && userInfo.teachingList.length) {
      this.setData({ teachingList: userInfo.teachingList })
    }
  },

  /* ========== 基本信息 ========== */
  onInput(e) {
    const field = e.currentTarget.dataset.field
    this.setData({ [`form.${field}`]: e.detail.value })
  },

  /* ========== 授课信息：增删 ========== */
  onAddTeaching() {
    this.setData({
      teachingList: [...this.data.teachingList, { grade: '', subjects: [], hourlyRate: '' }]
    })
  },

  onDeleteTeaching(e) {
    const ti = e.currentTarget.dataset.ti
    const list = [...this.data.teachingList]
    if (list.length <= 1) return
    list.splice(ti, 1)
    this.setData({ teachingList: list })
  },

  /* ========== 授课信息：年级 ========== */
  onTeachingGradeChange(e) {
    const ti = e.currentTarget.dataset.ti
    const grade = this.data.gradeOptions[e.detail.value]
    this.setData({ [`teachingList[${ti}].grade`]: grade })
  },

  /* ========== 授课信息：时薪 ========== */
  onTeachingRateInput(e) {
    const ti = e.currentTarget.dataset.ti
    this.setData({ [`teachingList[${ti}].hourlyRate`]: e.detail.value })
  },

  /* ========== 科目弹窗 ========== */

  // 打开弹窗
  onOpenSubjectPicker(e) {
    const ti = e.currentTarget.dataset.ti
    const subjects = [...this.data.teachingList[ti].subjects]
    const preset = this.data.subjectOptions
    this.setData({
      showSubjectPicker: true,
      editingTi: ti,
      tempSubjects: subjects,
      customSubjectsInTemp: subjects.filter(s => preset.indexOf(s) === -1)
    })
  },

  // 关闭
  onCloseSubjectPicker() {
    this.setData({
      showSubjectPicker: false, editingTi: -1,
      tempSubjects: [], customSubjectsInTemp: [],
      showCustomDialog: false, customDialogValue: ''
    })
  },

  // 勾选/取消
  onTempSubjectToggle(e) {
    const subject = e.currentTarget.dataset.subject

    // "其他" 触发自定义科目输入弹窗
    if (subject === '其他') {
      this.setData({ showCustomDialog: true, customDialogValue: '' })
      return
    }

    const subjects = [...this.data.tempSubjects]
    const idx = subjects.indexOf(subject)
    idx > -1 ? subjects.splice(idx, 1) : subjects.push(subject)

    const preset = this.data.subjectOptions
    this.setData({
      tempSubjects: subjects,
      customSubjectsInTemp: subjects.filter(s => preset.indexOf(s) === -1)
    })
  },

  // 自定义科目弹窗：输入
  onCustomDialogInput(e) {
    this.setData({ customDialogValue: e.detail.value })
  },

  // 自定义科目弹窗：取消
  onCancelCustomDialog() {
    this.setData({ showCustomDialog: false, customDialogValue: '' })
  },

  // 自定义科目弹窗：确认
  onConfirmCustomDialog() {
    const val = this.data.customDialogValue.trim()
    if (!val) {
      wx.showToast({ title: '科目名称不能为空', icon: 'none' })
      return
    }
    if (this.data.tempSubjects.indexOf(val) > -1) {
      wx.showToast({ title: '已存在该科目', icon: 'none' })
      return
    }
    const subjects = [...this.data.tempSubjects, val]
    const preset = this.data.subjectOptions
    this.setData({
      tempSubjects: subjects,
      customSubjectsInTemp: subjects.filter(s => preset.indexOf(s) === -1),
      showCustomDialog: false,
      customDialogValue: ''
    })
  },

  // 移除自定义科目标签
  onRemoveCustomSubjectTemp(e) {
    const subject = e.currentTarget.dataset.subject
    const subjects = this.data.tempSubjects.filter(s => s !== subject)
    const preset = this.data.subjectOptions
    this.setData({
      tempSubjects: subjects,
      customSubjectsInTemp: subjects.filter(s => preset.indexOf(s) === -1)
    })
  },

  // 确定
  onConfirmSubjects() {
    const ti = this.data.editingTi
    if (ti < 0) return
    // 过滤掉“其他”（仅为触发入口，非真实科目）
    const finalSubjects = this.data.tempSubjects.filter(s => s !== '其他')
    this.setData({
      [`teachingList[${ti}].subjects`]: finalSubjects,
      showSubjectPicker: false, editingTi: -1,
      tempSubjects: [], customSubjectsInTemp: [],
      showCustomDialog: false, customDialogValue: ''
    })
  },

  /* ========== 服务范围 ========== */
  onRegionChange(e) {
    this.setData({ 'form.service_area': e.detail.value })
  },

  /* ========== 位置 ========== */
  chooseLocation() {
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
            content: '请在设置中允许获取位置信息',
            confirmText: '去设置',
            success: (r) => { if (r.confirm) wx.openSetting() }
          })
        }
      }
    })
  },

  /* ========== 校验 ========== */
  validate() {
    const { form, location, teachingList } = this.data

    if (!form.nickname.trim()) return this.toast('请输入昵称')
    if (!form.phone.trim() || form.phone.length !== 11) return this.toast('请输入正确的手机号')

    for (let i = 0; i < teachingList.length; i++) {
      const t = teachingList[i]
      if (!t.grade) return this.toast(`第${i + 1}条授课信息：请选择年级`)
      if (!t.subjects.length) return this.toast(`第${i + 1}条授课信息：请选择至少一个科目`)
      const rate = Number(t.hourlyRate)
      if (!t.hourlyRate || rate <= 0) return this.toast(`第${i + 1}条授课信息：请输入期望时薪`)
    }

    if (!location.latitude) return this.toast('请选择当前位置')
    return true
  },

  toast(msg) {
    wx.showToast({ title: msg, icon: 'none' })
    return false
  },

  /* ========== 提交 ========== */
  onSubmit() {
    if (!this.validate()) return

    this.setData({ submitting: true })
    wx.showLoading({ title: '保存中...', mask: true })

    const { form, location, teachingList, editMode, userId } = this.data
    const role = wx.getStorageSync('userRole') || 'teacher'

    const userData = {
      role,
      nickname: form.nickname.trim(),
      phone: form.phone.trim(),
      teaching_list: teachingList,
      commute_minutes: Number(form.commute_minutes) || 0,
      service_area: form.service_area,
      location: {
        name: location.name || '',
        address: location.address || '',
        type: 'Point',
        coordinates: [location.longitude, location.latitude]
      },
      updated_at: new Date()
    }

    // 更新本地缓存
    const cached = wx.getStorageSync('userInfo') || {}
    cached.teachingList = teachingList
    wx.setStorageSync('userInfo', cached)

    // 编辑模式：更新；新建模式：添加
    const savePromise = editMode && userId
      ? db.collection('users').doc(userId).update({ data: userData })
      : db.collection('users').add({ data: { ...userData, created_at: new Date() } })

    savePromise
      .then(() => {
        wx.hideLoading()
        wx.showToast({ title: '保存成功', icon: 'success', duration: 1500 })

        // 同步更新缓存
        db.collection('users').doc(userId || '').get().then(res => {
          if (res.data) wx.setStorageSync('userInfo', res.data)
        }).catch(() => {})

        if (editMode) {
          setTimeout(() => wx.navigateBack(), 1500)
        } else {
          const target = role === 'teacher' ? '/pages/hall/hall' : '/pages/publish/publish'
          setTimeout(() => wx.switchTab({ url: target }), 1500)
        }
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
