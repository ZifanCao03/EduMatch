const db = wx.cloud.database()

Page({
  data: {
    /* 反馈类型 */
    typeOptions: ['功能建议', 'Bug反馈', '体验问题', '其他'],
    typeIndex: 0,
    selectedType: '功能建议',

    /* 反馈内容 */
    content: '',
    contentLen: 0,

    /* 上传图片 */
    images: [],

    /* 联系方式 */
    contact: '',

    submitting: false
  },

  /* ========== 反馈类型选择 ========== */
  onTypeChange(e) {
    const idx = e.detail.value
    this.setData({
      typeIndex: idx,
      selectedType: this.data.typeOptions[idx]
    })
  },

  /* ========== 反馈内容输入 ========== */
  onContentInput(e) {
    const value = e.detail.value
    this.setData({
      content: value,
      contentLen: value.length
    })
  },

  /* ========== 图片上传 ========== */
  onChooseImage() {
    const { images } = this.data
    const remain = 3 - images.length
    if (remain <= 0) {
      wx.showToast({ title: '最多上传3张图片', icon: 'none' })
      return
    }

    wx.chooseImage({
      count: remain,
      sizeType: ['compressed'],
      sourceType: ['album', 'camera'],
      success: (res) => {
        const newPaths = res.tempFilePaths
        // 先添加到本地预览
        this.setData({ images: [...images, ...newPaths] })

        // 异步上传到云存储
        wx.showLoading({ title: '上传中...', mask: true })
        const uploadTasks = newPaths.map((path) => {
          const cloudPath = `feedback/${Date.now()}_${Math.random().toString(36).slice(2, 8)}.jpg`
          return wx.cloud.uploadFile({
            cloudPath,
            filePath: path
          })
        })

        Promise.all(uploadTasks)
          .then((results) => {
            wx.hideLoading()
            const uploadedIds = results.map(r => r.fileID)
            // 替换本地路径为云文件ID
            const merged = [...this.data.images]
            // 找到刚刚添加的本地路径并替换
            const startIdx = merged.length - newPaths.length
            for (let i = 0; i < newPaths.length; i++) {
              merged[startIdx + i] = uploadedIds[i]
            }
            this.setData({ images: merged })
          })
          .catch(err => {
            wx.hideLoading()
            console.error('图片上传失败：', err)
            // 移除上传失败的图片
            const imgs = [...this.data.images]
            imgs.splice(imgs.length - newPaths.length, newPaths.length)
            this.setData({ images: imgs })
            wx.showToast({ title: '图片上传失败，请重试', icon: 'none' })
          })
      }
    })
  },

  /* 移除图片 */
  onRemoveImage(e) {
    const idx = e.currentTarget.dataset.index
    const images = [...this.data.images]
    images.splice(idx, 1)
    this.setData({ images })
  },

  /* ========== 联系方式输入 ========== */
  onContactInput(e) {
    this.setData({ contact: e.detail.value })
  },

  /* ========== 校验 ========== */
  validate() {
    if (!this.data.content.trim()) {
      wx.showToast({ title: '请输入反馈内容', icon: 'none' })
      return false
    }
    if (this.data.content.length > 300) {
      wx.showToast({ title: '反馈内容不能超过300字', icon: 'none' })
      return false
    }
    return true
  },

  /* ========== 提交 ========== */
  onSubmit() {
    if (!this.validate()) return

    this.setData({ submitting: true })
    wx.showLoading({ title: '提交中...', mask: true })

    const { selectedType, content, images, contact } = this.data
    const userInfo = wx.getStorageSync('userInfo') || {}

    const feedbackData = {
      type: selectedType,
      content: content.trim(),
      images: images.filter(img => img.startsWith('cloud://')),
      contact: contact.trim(),
      userId: userInfo._id || '',
      nickname: userInfo.nickname || userInfo.nickName || '',
      created_at: new Date(),
      status: 'pending'
    }

    db.collection('feedback').add({ data: feedbackData })
      .then(() => {
        wx.hideLoading()
        wx.showToast({ title: '感谢您的反馈，我们会尽快处理', icon: 'success', duration: 2000 })
        setTimeout(() => {
          wx.navigateBack()
        }, 2000)
      })
      .catch(err => {
        wx.hideLoading()
        this.setData({ submitting: false })
        console.error('提交反馈失败：', err)
        wx.showToast({ title: '提交失败，请稍后重试', icon: 'none' })
      })
  }
})
