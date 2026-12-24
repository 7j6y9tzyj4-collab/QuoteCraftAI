Pod::Spec.new do |s|
  s.name           = 'QcBg'
  s.version        = '1.0.0'
  s.summary        = 'Background time for GPS event delivery'
  s.description    = 'Holds an iOS background task while a geofence event is saved and sent.'
  s.author         = 'K&V House Renovation'
  s.homepage       = 'https://quotecraftai-app.vercel.app'
  s.license        = { :type => 'UNLICENSED' }
  s.platforms      = { :ios => '16.4' }
  s.swift_version  = '5.9'
  s.source         = { git: '' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'

  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES'
  }

  s.source_files = "**/*.{h,m,mm,swift,hpp,cpp}"
end
