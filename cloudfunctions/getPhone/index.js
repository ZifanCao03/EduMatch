const cloud = require('wx-server-sdk')
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })

exports.main = async (event, context) => {
  try {
    const res = await cloud.getOpenData({
      list: [event.cloudID]
    })
    const phoneData = res.list[0].data
    return {
      phoneNumber: phoneData.phoneNumber,
      purePhoneNumber: phoneData.purePhoneNumber,
      countryCode: phoneData.countryCode
    }
  } catch (err) {
    console.error('获取手机号失败：', err)
    return {
      phoneNumber: '',
      error: err.message
    }
  }
}
