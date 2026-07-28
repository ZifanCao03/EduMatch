const db = wx.cloud.database()

Page({
  data: {
    orderId: '',
    orderNumber: '',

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
    saving: false,
    loading: true
  },

  onLoad(options) {
    const id = options.id
    if (!id) {
      wx.showToast({ title: '订单ID缺失', icon: 'none' })
      setTimeout(() => wx.navigateBack(), 1200)
      return
    }
    this.setData({ orderId: id })
    this.loadOrder(id)
  },

  /* 加载订单数据并预填表单 */
  loadOrder(id) {
    this.setData({ loading: true })

    db.collection('orders').doc(id).get()
      .then(res => {
        const order = res.data
        if (!order) {
          wx.showToast({ title: '订单不存在', icon: 'none' })
          setTimeout(() => wx.navigateBack(), 1200)
          return
        }

        this.setData({
          orderNumber: order.orderNumber || '',
          form: {
            subject: order.subject || '',
            grade: order.grade || '',
            address: order.address || order.address_detail || '',
            latitude: order.latitude || null,
            longitude: order.longitude || null,
            priceMin: String(order.price_min || ''),
            priceMax: String(order.price_max || ''),
            frequency: order.frequency || '',
            duration: order.duration || '',
            remark: order.remark || ''
          },
          loading: false
        })
      })
      .catch(err => {
        console.error('加载订单失败：', err)
        this.setData({ loading: false })
        wx.showToast({ title: '加载订单数据失败', icon: 'none' })
      })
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

  /* ========== 表单校验 ========== */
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

  /* ========== 保存修改 ========== */
  onSave() {
    if (!this.validate()) {
      const firstError = Object.values(this.data.errors)[0]
      wx.showToast({ title: firstError, icon: 'none' })
      return
    }

    this.setData({ saving: true })

    const { form, orderId } = this.data
    const updateData = {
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
      updated_at: new Date()
    }

    db.collection('orders').doc(orderId).update({ data: updateData })
      .then(() => {
        wx.showToast({ title: '修改成功', icon: 'success', duration: 1500 })
        this.setData({ saving: false })
        // 延迟返回，让用户看到提示
        setTimeout(() => {
          wx.navigateBack()
        }, 1500)
      })
      .catch(err => {
        console.error('保存修改失败：', err)
        this.setData({ saving: false })
        wx.showToast({ title: '保存失败，请重试', icon: 'none' })
      })
  },

  /* ========== 取消 ========== */
  onCancel() {
    wx.navigateBack()
  }
})
