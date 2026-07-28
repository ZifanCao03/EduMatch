const db = wx.cloud.database()

Page({
  data: {
    statusBarHeight: 20,

    /* 认证状态：none / pending / approved / rejected */
    certStatus: 'none',
    certRecord: null,

    /* 学生证认证（必须） */
    studentCardImg: '',
    school: '',
    major: '',

    /* 教师资格证认证（可选） */
    teacherCertImg: '',
    certNumber: '',

    /* 提交状态 */
    submitting: false
  },

  onLoad() {
    const sysInfo = wx.getSystemInfoSync()
    this.setData({ statusBarHeight: sysInfo.statusBarHeight })
    this.loadCertStatus()
  },

  /* ========== 加载认证状态 ========== */
  loadCertStatus() {
    const app = getApp()
    const openid = app.globalData.openid || wx.getStorageSync('openid')
    if (!openid) return

    db.collection('certifications')
      .where({ _openid: openid })
      .orderBy('created_at', 'desc')
      .limit(1)
      .get()
      .then(res => {
        if (res.data && res.data.length > 0) {
          const record = res.data[0]
          this.setData({
            certStatus: record.status || 'none',
            certRecord: record,
            studentCardImg: record.studentCardImg || '',
            school: record.school || '',
            major: record.major || '',
            teacherCertImg: record.teacherCertImg || '',
            certNumber: record.certNumber || ''
          })
        }
      })
      .catch(err => {
        console.error('加载认证状态失败：', err)
      })
  },

  /* ========== 上传学生证 ========== */
  onUploadStudentCard() {
    wx.chooseImage({
      count: 1,
      sizeType: ['compressed'],
      sourceType: ['album', 'camera'],
      success: (res) => {
        this.uploadImage(res.tempFilePaths[0], 'certifications/', (fileID) => {
          this.setData({ studentCardImg: fileID })
        })
      }
    })
  },

  /* ========== 上传教师资格证 ========== */
  onUploadTeacherCert() {
    wx.chooseImage({
      count: 1,
      sizeType: ['compressed'],
      sourceType: ['album', 'camera'],
      success: (res) => {
        this.uploadImage(res.tempFilePaths[0], 'certifications/', (fileID) => {
          this.setData({ teacherCertImg: fileID })
        })
      }
    })
  },

  /* ========== 通用图片上传 ========== */
  uploadImage(path, folder, callback) {
    wx.showLoading({ title: '上传中...', mask: true })
    const cloudPath = `${folder}${Date.now()}_${Math.random().toString(36).slice(2, 8)}.jpg`
    wx.cloud.uploadFile({
      cloudPath,
      filePath: path,
      success: (res) => {
        wx.hideLoading()
        callback(res.fileID)
      },
      fail: (err) => {
        wx.hideLoading()
        console.error('图片上传失败：', err)
        wx.showToast({ title: '上传失败，请重试', icon: 'none' })
      }
    })
  },

  /* ========== 移除图片 ========== */
  onRemoveStudentCard() {
    this.setData({ studentCardImg: '' })
  },

  onRemoveTeacherCert() {
    this.setData({ teacherCertImg: '' })
  },

  /* ========== 表单输入 ========== */
  onSchoolInput(e) {
    this.setData({ school: e.detail.value })
  },

  onMajorInput(e) {
    this.setData({ major: e.detail.value })
  },

  onCertNumberInput(e) {
    this.setData({ certNumber: e.detail.value })
  },

  /* ========== 校验 ========== */
  validate() {
    if (!this.data.studentCardImg) {
      wx.showToast({ title: '请上传学生证照片', icon: 'none' })
      return false
    }
    if (!this.data.school.trim()) {
      wx.showToast({ title: '请输入学校名称', icon: 'none' })
      return false
    }
    if (!this.data.major.trim()) {
      wx.showToast({ title: '请输入专业名称', icon: 'none' })
      return false
    }
    /* 如果上传了教师资格证，则编号必填 */
    if (this.data.teacherCertImg && !this.data.certNumber.trim()) {
      wx.showToast({ title: '请输入教师资格证编号', icon: 'none' })
      return false
    }
    return true
  },

  /* ========== 提交认证 ========== */
  onSubmit() {
    if (!this.validate()) return
    if (this.data.submitting) return

    this.setData({ submitting: true })
    wx.showLoading({ title: '提交中...', mask: true })

    const { studentCardImg, school, major, teacherCertImg, certNumber } = this.data
    const app = getApp()

    const certData = {
      studentCardImg,
      school: school.trim(),
      major: major.trim(),
      teacherCertImg,
      certNumber: certNumber.trim(),
      status: 'pending',
      created_at: db.serverDate(),
      updated_at: db.serverDate()
    }

    /* 已有记录则更新，否则新增 */
    const savePromise = this.data.certRecord && this.data.certRecord._id
      ? db.collection('certifications').doc(this.data.certRecord._id).update({ data: { ...certData, updated_at: db.serverDate() } })
      : db.collection('certifications').add({ data: certData })

    savePromise
      .then(() => {
        wx.hideLoading()
        this.setData({ submitting: false, certStatus: 'pending' })
        wx.showToast({ title: '认证已提交，请等待审核', icon: 'success', duration: 2000 })
        /* 刷新状态 */
        setTimeout(() => { this.loadCertStatus() }, 2000)
      })
      .catch(err => {
        wx.hideLoading()
        this.setData({ submitting: false })
        console.error('提交认证失败：', err)
        wx.showToast({ title: '提交失败，请稍后重试', icon: 'none' })
      })
  },

  /* ========== 导航 ========== */
  onBack() {
    wx.navigateBack()
  }
})
