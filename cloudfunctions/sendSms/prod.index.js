const cloud = require('wx-server-sdk')
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })

const db = cloud.database()
const _ = db.command

// ========== 生产环境配置（替换为你的真实值）==========
const SMS_APP_ID = '1400XXXXXX'     // 短信应用 SDK AppID
const SMS_APP_KEY = '你的AppKey'     // 短信应用 AppKey
const SMS_SIGN = 'EduMatch'              // 短信签名（需审核通过）
const SMS_TEMPLATE_ID = '1234567'    // 模板ID（需审核通过）
const CODE_EXPIRE_MINUTES = 5
// =====================================================

// 引入腾讯云 SMS SDK
const tencentcloud = require('tencentcloud-sdk-nodejs-sms')
const SmsClient = tencentcloud.sms.v20210111.Client

exports.main = async (event) => {
  const { phone } = event

  if (!phone || !/^1\d{10}$/.test(phone)) {
    return { success: false, msg: '手机号格式不正确' }
  }

  // 检查60秒内是否已发送
  const recent = await db.collection('sms_codes')
    .where({
      phone,
      created_at: _.gte(new Date(Date.now() - 60 * 1000))
    })
    .count()

  if (recent.total > 0) {
    return { success: false, msg: '发送过于频繁，请60秒后再试' }
  }

  // 生成6位验证码
  const code = String(Math.floor(100000 + Math.random() * 900000))

  // 调用腾讯云短信 API 发送
  try {
    const client = new SmsClient({
      credential: {
        secretId: SMS_APP_ID,
        secretKey: SMS_APP_KEY
      },
      region: 'ap-guangzhou',
      profile: { signMethod: 'HmacSHA1', httpProfile: { reqMethod: 'POST', reqTimeout: 10 } }
    })

    await client.SendSms({
      PhoneNumberSet: ['+86' + phone],
      SmsSdkAppId: SMS_APP_ID,
      SignName: SMS_SIGN,
      TemplateId: SMS_TEMPLATE_ID,
      TemplateParamSet: [code, String(CODE_EXPIRE_MINUTES)]
    })
  } catch (smsErr) {
    console.error('短信发送失败:', smsErr)
    return { success: false, msg: '短信发送失败，请稍后重试' }
  }

  // 验证码存入数据库（5分钟过期）
  const expireAt = new Date(Date.now() + CODE_EXPIRE_MINUTES * 60 * 1000)
  await db.collection('sms_codes').add({
    data: {
      phone,
      code,
      expireAt,
      used: false,
      created_at: new Date()
    }
  })

  return { success: true, msg: '验证码已发送' }
}
